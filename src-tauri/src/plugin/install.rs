//! Putting a plugin in the plugins folder, and taking it out.
//!
//! An installed plugin is a folder with a manifest and the modules it names,
//! already built: the application compiles nothing. It arrives as that folder
//! or as an archive of it, is read before it is kept, and lands under its own
//! id, so installing a newer version replaces the older one and two plugins
//! cannot argue over a folder name.
//!
//! Whoever installs one is trusting it. Its modules run in the page with
//! everything else, so what the manifest asks for is a promise the host holds
//! the plugin's props to and not a wall around its code.

use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::commands::archive::{self, ArchiveError};
use crate::files::transfer::{copy_tree, Stage};
use crate::files::{names, FileError};
use crate::plugin::discover::MANIFEST;
use crate::plugin::manifest::{Manifest, ManifestError};

/// The most a plugin may unpack to. Modules and a few pictures; something
/// bigger is somebody choosing the wrong archive.
const LIMIT: u64 = 256 * 1024 * 1024;

#[derive(Debug)]
pub enum InstallError {
    /// Nothing with a manifest was found there.
    NoManifest,
    Manifest(ManifestError),
    /// The application already ships a plugin with this id.
    BuiltIn(String),
    Archive(ArchiveError),
    File(FileError),
}

impl fmt::Display for InstallError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoManifest => write!(f, "there is no {MANIFEST} in it, so it is not a plugin"),
            Self::Manifest(error) => write!(f, "{error}"),
            Self::BuiltIn(id) => write!(f, "{id:?} comes with the application"),
            Self::Archive(error) => write!(f, "{error}"),
            Self::File(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for InstallError {}

impl From<io::Error> for InstallError {
    fn from(error: io::Error) -> Self {
        Self::File(error.into())
    }
}

impl From<FileError> for InstallError {
    fn from(error: FileError) -> Self {
        Self::File(error)
    }
}

/// Install a plugin from a folder or an archive into `plugins`.
///
/// `built_in` is the ids that are taken. `discard` takes away the version
/// this one replaces.
pub fn install(
    from: &Path,
    plugins: &Path,
    built_in: &[String],
    discard: impl Fn(&Path) -> io::Result<()>,
) -> Result<Manifest, InstallError> {
    fs::create_dir_all(plugins)?;
    let stage = Stage::new(&plugins.join(".incoming"))?;
    let unpacked = stage.0.join("unpacked");
    let source = if from.is_dir() {
        from.to_path_buf()
    } else {
        archive::extract_all(from, &unpacked, Some(LIMIT)).map_err(InstallError::Archive)?;
        unpacked
    };

    let root = plugin_root(&source).ok_or(InstallError::NoManifest)?;
    let mut manifest =
        Manifest::parse(&fs::read_to_string(root.join(MANIFEST))?).map_err(InstallError::Manifest)?;
    if built_in.contains(&manifest.id) {
        return Err(InstallError::BuiltIn(manifest.id));
    }
    names::check(&manifest.id)?;

    let whole = stage.0.join("whole");
    copy_tree(&root, &whole)?;
    let home = plugins.join(&manifest.id);
    if home.exists() {
        discard(&home)?;
    }
    fs::rename(&whole, &home)?;
    manifest.directory = manifest.id.clone();
    Ok(manifest)
}

/// The folder holding the manifest: the one given, or the only one in it.
/// Archives downloaded from a code host wrap everything in one folder.
fn plugin_root(source: &Path) -> Option<PathBuf> {
    if source.join(MANIFEST).is_file() {
        return Some(source.to_path_buf());
    }
    let mut inside = fs::read_dir(source).ok()?.filter_map(Result::ok).map(|entry| entry.path());
    let only = inside.next()?;
    (inside.next().is_none() && only.join(MANIFEST).is_file()).then_some(only)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::sync::atomic::{AtomicU32, Ordering};

    struct Dir(PathBuf);

    impl Dir {
        fn new() -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!("yukifile-install-{}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).expect("mkdir");
            Self(path)
        }
        fn plugin(&self, at: &str, id: &str, version: &str) -> PathBuf {
            let folder = self.0.join(at);
            fs::create_dir_all(&folder).expect("mkdir");
            fs::write(folder.join(MANIFEST), format!(r#"{{"id":"{id}","version":"{version}"}}"#)).expect("write");
            fs::write(folder.join("panel.js"), "export default 1").expect("write");
            folder
        }
        fn archive(&self, members: &[(&str, &str)]) -> PathBuf {
            let path = self.0.join("plugin.zip");
            let mut zip = zip::ZipWriter::new(fs::File::create(&path).expect("create"));
            for (name, text) in members {
                zip.start_file(*name, zip::write::SimpleFileOptions::default()).expect("start");
                zip.write_all(text.as_bytes()).expect("write");
            }
            zip.finish().expect("finish");
            path
        }
        fn installed(&self) -> PathBuf {
            self.0.join("plugins")
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn gone(path: &Path) -> io::Result<()> {
        fs::remove_dir_all(path)
    }

    #[test]
    fn a_folder_lands_under_its_id_and_a_second_time_replaces_the_first() {
        let dir = Dir::new();
        install(&dir.plugin("v1", "example.notes", "1"), &dir.installed(), &[], gone).expect("install");
        fs::write(dir.installed().join("example.notes/stale.js"), "old").expect("write");

        let second = install(&dir.plugin("v2", "example.notes", "2"), &dir.installed(), &[], gone).expect("install");

        assert_eq!((second.version.as_str(), second.directory.as_str()), ("2", "example.notes"));
        assert!(dir.installed().join("example.notes/panel.js").exists());
        assert!(!dir.installed().join("example.notes/stale.js").exists(), "the old version was merged into");
    }

    #[test]
    fn an_archive_works_with_or_without_a_folder_around_it() {
        for prefix in ["", "notes-main/"] {
            let dir = Dir::new();
            let manifest = format!("{prefix}manifest.json");
            let module = format!("{prefix}lib/panel.js");
            let archive = dir.archive(&[(&manifest, r#"{"id":"example.notes"}"#), (&module, "1")]);

            install(&archive, &dir.installed(), &[], gone).expect("install");

            assert!(dir.installed().join("example.notes/lib/panel.js").exists(), "{prefix:?}");
        }
    }

    #[test]
    fn what_is_not_a_plugin_is_refused_and_leaves_nothing() {
        let dir = Dir::new();
        let taken = ["example.shipped".to_string()];
        let empty = dir.0.join("empty");
        fs::create_dir_all(&empty).expect("mkdir");
        let refused = [
            install(&empty, &dir.installed(), &taken, gone),
            install(&dir.archive(&[("../out.js", "x")]), &dir.installed(), &taken, gone),
            install(&dir.plugin("a", "example.shipped", "1"), &dir.installed(), &taken, gone),
            install(&dir.plugin("b", "up/../../out", "1"), &dir.installed(), &taken, gone),
        ];
        assert!(refused.iter().all(Result::is_err), "{refused:?}");
        let left: Vec<_> = fs::read_dir(dir.installed()).expect("read").filter_map(Result::ok).collect();
        assert!(left.iter().all(|entry| entry.file_name() == ".incoming"), "{left:?}");
    }
}
