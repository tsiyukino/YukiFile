//! What was downloaded lately, seen from the library it is meant for.
//!
//! Things are bought in a browser and land in one folder with everything else
//! a browser saves. This lists that folder so that a person can pick from it
//! without leaving the window, and says which of it the library has already.
//! Bringing something in is `file.bring`, as it is for a dropped file.
//!
//! The folder is the system's own for downloads unless a person named
//! another. It is outside the library, and only ever read here.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use tauri::Manager;

use crate::bridge::{BridgeError, Library};
use crate::files::duplicates;
use crate::scan::walk;
use crate::store::settings;

/// The setting naming the folder, when it is not the system's.
pub const SETTING: &str = "inbox";

/// The newest this many are listed. A downloads folder can hold years.
const MOST: usize = 500;

/// One thing in the folder.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Item {
    pub name: String,
    /// Where it is, as `file.bring` wants it.
    pub path: String,
    /// `file` or `folder`.
    pub kind: &'static str,
    /// In bytes. Nothing for a folder, whose size would take a walk to know.
    pub size: Option<u64>,
    /// When it arrived or last changed, in milliseconds since 1970.
    pub at: Option<i64>,
}

/// The folder and what is in it, newest first.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct InboxView {
    /// Nothing when the system has no such folder and nobody named one.
    pub folder: Option<String>,
    /// Whether it could be read. A drive may be unplugged.
    pub there: bool,
    pub items: Vec<Item>,
}

/// The folder a person named, or `usual`.
fn folder(library: &Library, usual: Option<PathBuf>) -> Result<Option<PathBuf>, BridgeError> {
    let named = library.with_connection(|connection| Ok(settings::get(connection, SETTING)?))?;
    Ok(named.map(PathBuf::from).or(usual))
}

pub fn inbox_list_in(library: &Library, usual: Option<PathBuf>) -> Result<InboxView, BridgeError> {
    let Some(folder) = folder(library, usual)? else {
        return Ok(InboxView { folder: None, there: false, items: Vec::new() });
    };
    let shown = Some(crate::libraries::plain(&folder));
    let Ok(entries) = std::fs::read_dir(&folder) else {
        return Ok(InboxView { folder: shown, there: false, items: Vec::new() });
    };
    // One that vanishes while it is being read was a download finishing under
    // another name; the next look has it.
    let mut items: Vec<Item> = entries.flatten().filter_map(|entry| item(library, &entry)).collect();
    items.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.name.cmp(&b.name)));
    items.truncate(MOST);
    Ok(InboxView { folder: shown, there: true, items })
}

fn item(library: &Library, entry: &std::fs::DirEntry) -> Option<Item> {
    let name = entry.file_name().to_str()?.to_string();
    let path = entry.path();
    // Followed, so that a shortcut to a folder counts as the folder.
    let metadata = std::fs::metadata(&path).ok()?;
    if name.starts_with('.') || holds(&path, library.root()) {
        return None;
    }
    let folder = metadata.is_dir();
    Some(Item {
        name,
        path: path.to_string_lossy().into_owned(),
        kind: if folder { "folder" } else { "file" },
        size: (!folder).then_some(metadata.len()),
        at: metadata
            .modified()
            .ok()
            .and_then(|at| at.duration_since(UNIX_EPOCH).ok())
            .map(|since| since.as_millis() as i64),
    })
}

/// Whether a library lies in a folder. One kept among the downloads cannot be
/// brought into itself.
fn holds(folder: &Path, library: &Path) -> bool {
    folder.canonicalize().is_ok_and(|folder| library.starts_with(folder))
}

/// Where in the library each of these files already is, byte for byte.
///
/// Asked apart from the list, since answering reads whatever has the size of
/// something in the library, and a list should not wait for that.
pub fn inbox_held_in(
    library: &Library,
    usual: Option<PathBuf>,
    names: &[String],
) -> Result<Vec<Option<String>>, BridgeError> {
    let Some(folder) = folder(library, usual)? else { return Ok(vec![None; names.len()]) };
    let walked = walk::walk(library.root());
    let asked: Vec<PathBuf> = names
        .iter()
        // A name, never a way out of the folder.
        .map(|name| Path::new(name).file_name().map(|name| folder.join(name)).unwrap_or_default())
        .collect();
    Ok(duplicates::held(library.root(), &walked.entries, &asked))
}

#[tauri::command]
pub async fn inbox_list<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    library: tauri::State<'_, Library>,
) -> Result<InboxView, BridgeError> {
    inbox_list_in(&library, app.path().download_dir().ok())
}

#[tauri::command]
pub async fn inbox_held<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    library: tauri::State<'_, Library>,
    names: Vec<String>,
) -> Result<Vec<Option<String>>, BridgeError> {
    inbox_held_in(&library, app.path().download_dir().ok(), &names)
}
