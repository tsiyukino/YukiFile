//! The application.
//!
//! Everything of substance is in the library crate; this opens a library,
//! loads whatever plugins are installed, and hands both to Tauri as state.
//!
//! # Startup is where the two failure modes are told apart
//!
//! A plugin directory that will not parse is skipped and reported. A set of
//! plugins that do not satisfy each other refuses to load at all. `discover`
//! and `Registry::load` draw that line; this only has to respect it, and
//! respecting it means an unsatisfied dependency stops startup while a
//! leftover folder does not.

// The console window on Windows release builds is noise for a GUI app; a
// debug build keeps it, because that is where a panic message has to go.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Mutex;

use tauri::http::{header, Response, StatusCode};
use yukifile::bridge::backups::Recovered;
use yukifile::bridge::files::opened_dir;
use yukifile::bridge::plugins::{LeftOut, PluginsDir};
use yukifile::bridge::unity::Projects;
use yukifile::bridge::Library;
use yukifile::libraries;
use yukifile::plugin::{discover, enabled, registry::Registry, serve};
use yukifile::register_commands;
use yukifile::store::backup::{self, Copy};

fn main() -> ExitCode {
    match start() {
        Ok(()) => ExitCode::SUCCESS,
        Err(problem) => {
            eprintln!("yukifile could not start: {problem}");
            ExitCode::FAILURE
        }
    }
}

fn start() -> Result<(), String> {
    let config = libraries::config_dir();
    let remembered = config.as_deref().map(libraries::read).unwrap_or_default();
    let root = library_root(&remembered, config.as_deref())?;
    let (library, recovered, unsaved) = open_library(&root)?;
    let installed = config.as_deref().map(|dir| dir.join("plugins"));
    let (registry, skipped) = load_plugins(&root.join(DATA), installed.as_deref())?;

    // Remember what opened, and clear a switch that has now happened. A
    // failure here costs the recent list, never the window.
    if let Some(dir) = config.as_deref() {
        let opened = remembered.opened(&libraries::plain(library.root()));
        if let Err(error) = libraries::write(dir, &opened) {
            eprintln!("could not remember the library: {error}");
        }
    }

    // What happened before the window existed, reported from inside `setup`.
    //
    // The log plugin attaches its logger in its own setup hook, which runs
    // during `run()` -- so a `log::info!` anywhere above this is written to a
    // logger that does not exist yet and vanishes. Registering the plugin
    // earlier does not help; only logging later does.
    let opened = root.display().to_string();
    let plugins = registry.plugins().len();

    // Copies opened out of archives last time. Whatever a program still holds
    // open stays, and goes the time after.
    if let Err(error) = std::fs::remove_dir_all(opened_dir()) {
        if error.kind() != std::io::ErrorKind::NotFound {
            eprintln!("could not clear {}: {error}", opened_dir().display());
        }
    }

    let brought_back = recovered.as_ref().map(|copy| copy.name.clone());
    let recovered = Recovered(Mutex::new(recovered.map(|copy| copy.at * 1000)));

    let installed_files = installed.clone();
    let builder = tauri::Builder::default()
        .plugin(logging())
        .plugin(tauri_plugin_dialog::init())
        .manage(LeftOut(skipped.clone()))
        .register_uri_scheme_protocol(serve::SCHEME, move |_app, request| {
            plugin_file(installed_files.as_deref(), request.uri().path())
        })
        .setup(move |_app| {
            log::info!("opened {opened}");
            log::info!("{plugins} plugins loaded");
            if let Some(reason) = &unsaved {
                log::warn!("the library was not backed up: {reason}");
            }
            if let Some(name) = &brought_back {
                log::warn!("the database was damaged; opened the backup {name} instead");
            }
            for (directory, reason) in &skipped {
                log::warn!("plugin {directory} was not loaded: {reason}");
            }
            Ok(())
        })
        .manage(library)
        .manage(recovered)
        .manage(Projects::default())
        .manage(registry)
        .manage(PluginsDir(installed.clone()))
        .manage(yukifile::bridge::libraries::ConfigDir(config));

    register_commands!(builder)
        .run(tauri::generate_context!())
        .map_err(|error| format!("the window could not open: {error}"))
}

/// Where log lines go.
///
/// Three places, because each answers a different question. The terminal is
/// what you watch while working. A file is what you send when something went
/// wrong an hour ago, which is the case this exists for — three of the bugs
/// found on the first real run were diagnosed by guessing from a screenshot.
/// The webview console is where frontend lines were going anyway, and routing
/// them here puts a panel's complaint in the same file as the command it
/// called.
///
/// Info by default. Debug on every command would bury the lines worth reading
/// under the ones that are only interesting when you already know where to
/// look.
/// Answer a request for an installed plugin's file.
///
/// Any origin may read it: the page's own is different in development and in
/// a build, a module import from another origin needs saying so, and the files
/// are ones the person put there.
fn plugin_file(plugins: Option<&std::path::Path>, path: &str) -> Response<Vec<u8>> {
    let served = plugins.and_then(|folder| serve::file(folder, path));
    let (status, content_type, body) = match served {
        Some(served) => (StatusCode::OK, served.content_type, served.bytes),
        None => (StatusCode::NOT_FOUND, "text/plain", Vec::new()),
    };
    let mut response = Response::new(body);
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, header::HeaderValue::from_static(content_type));
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, header::HeaderValue::from_static("*"));
    headers.insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-store"));
    response
}

fn logging() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_log::Builder::new()
        .level(log::LevelFilter::Info)
        .targets([
            tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
            tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir {
                file_name: Some("yukifile".into()),
            }),
            tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Webview),
        ])
        .build()
}

/// Which library to open.
///
/// A switch made from the window, then a folder named on the command line,
/// then the library opened last (`libraries::choose`). A remembered library
/// whose folder is gone -- a drive not plugged in -- is passed over rather
/// than recreated empty, and the picker still lists it.
///
/// With nothing chosen, a scratch library rather than the working directory.
/// Started from a shortcut the working directory is wherever the shortcut
/// says, often the install folder, and making that a library would write
/// `.yukifile/` into it. A window that opens on an empty scratch library can
/// say "open a library" from its picker; a GUI that exits with a message on
/// stderr has, from where the person is sitting, done nothing at all.
fn library_root(remembered: &libraries::Remembered, config: Option<&std::path::Path>) -> Result<PathBuf, String> {
    if let Some(chosen) = libraries::choose(remembered, std::env::args().nth(1)) {
        let path = PathBuf::from(&chosen);
        if path.is_dir() {
            return Ok(path);
        }
        eprintln!("{chosen} is not there any more; opening a scratch library instead");
    }

    let here =
        std::env::current_dir().map_err(|error| format!("no working directory: {error}"))?;

    // `tauri dev` runs from `src-tauri/`, so the working directory during
    // development is the source tree. Its scratch library lives under
    // `target/`, where a `cargo clean` takes it away with everything else.
    let scratch = if here.join("Cargo.toml").is_file() || here.join("package.json").is_file() {
        here.join("target").join("scratch-library")
    } else if let Some(dir) = config {
        dir.join("scratch-library")
    } else {
        here.join("scratch-library")
    };
    std::fs::create_dir_all(&scratch)
        .map_err(|error| format!("cannot create {}: {error}", scratch.display()))?;
    eprintln!(
        "no library chosen, so opening {}.\n\
         Choose one from the window, or pass a folder: yukifile <path>",
        scratch.display()
    );
    Ok(scratch)
}

/// Where a library keeps what Yukifile wrote: the database, the plugin list.
///
/// Named once because three places need it, and a rename that reached two of
/// them would open the library in one directory and read its plugin list from
/// another.
const DATA: &str = ".yukifile";

/// Open the library's database, creating it if this is the first run.
///
/// Data lives in `.yukifile/` at the library root, so the whole library is
/// self-contained and can be copied to another machine. With it comes the
/// backup it had to be brought back from, if its database was damaged, and
/// why today's backup was not made, if it was not.
fn open_library(root: &std::path::Path) -> Result<(Library, Option<Copy>, Option<String>), String> {
    let data = root.join(DATA);
    std::fs::create_dir_all(&data)
        .map_err(|error| format!("cannot create {}: {error}", data.display()))?;

    let mut unsaved = None;
    let opened = backup::open(&data.join("library.db"), |error| unsaved = Some(error.to_string()))
        .map_err(|error| format!("cannot open the library: {error}"))?;

    let library = Library::new(root, opened.connection).map_err(|error| error.to_string())?;
    Ok((library, opened.recovered, unsaved))
}

/// Read `plugins/` and resolve what it holds.
///
/// A directory that will not parse is reported and skipped; the rest load.
/// One that clashes with another, or needs what nothing provides, is left out
/// with its reason and the rest run. Both are a person's ordinary doing -- a
/// second plugin installed, a needed one switched off -- and neither may stop
/// the window opening.
fn load_plugins(
    data: &std::path::Path,
    installed: Option<&std::path::Path>,
) -> Result<(Registry, Vec<(String, String)>), String> {
    let found = discover::everything(installed)
        .map_err(|error| format!("cannot read plugins: {error}"))?;

    // Carried out rather than logged here: no logger exists yet, and a skip
    // written to one that does not exist is a plugin that silently did not
    // load, which is the thing `discover` reports skips to prevent.
    let mut skipped: Vec<(String, String)> = found
        .skipped
        .iter()
        .map(|s| (s.directory.clone(), s.reason.clone()))
        .collect();

    // What is installed is one question; what this library runs is another.
    // Without the second, every plugin under `plugins/` runs everywhere, and
    // "record every file and folder" becomes a rule nobody chose.
    let enabled = enabled::read(data);
    if let Some(complaint) = &enabled.complaint {
        skipped.push((DATA.into(), complaint.clone()));
    }
    for id in enabled::missing(&found.manifests, enabled.ids.as_ref()) {
        skipped.push((id, "enabled by this library but not installed".into()));
    }

    let wanted = enabled::filter(found.manifests, enabled.ids.as_ref());
    let (registry, left_out) = Registry::load_what_fits(wanted);
    skipped.extend(left_out);
    Ok((registry, skipped))
}
