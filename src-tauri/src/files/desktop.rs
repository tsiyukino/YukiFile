//! Handing a file to the rest of the computer.
//!
//! The only module that starts another program. Each function is one call into
//! the system with the path written the way the system's own shell writes it:
//! the `\\?\` form `canonicalize` returns is one Explorer cannot parse.

use std::io;
use std::path::{Path, PathBuf};

use crate::files::steps::Bin;
use crate::libraries::plain;

/// Open with whatever the person's system opens this kind of file with.
pub fn open(path: &Path) -> io::Result<()> {
    opener::open(plain(path)).map_err(io::Error::other)
}

/// Show it in the system's file manager, selected.
pub fn reveal(path: &Path) -> io::Result<()> {
    opener::reveal(plain(path)).map_err(io::Error::other)
}

/// Send one thing to the recycle bin.
pub fn recycle(path: &Path) -> io::Result<()> {
    RecycleBin.recycle(&[path.to_path_buf()])
}

/// The system's recycle bin.
pub struct RecycleBin;

impl Bin for RecycleBin {
    fn recycle(&self, paths: &[PathBuf]) -> io::Result<()> {
        trash::delete_all(paths.iter().map(|path| plain(path))).map_err(io::Error::other)
    }

    /// The bin lists what it holds with where each came from. Two things may
    /// have been thrown away from one place; the later is the one meant.
    #[cfg(any(windows, all(unix, not(any(target_os = "macos", target_os = "ios", target_os = "android")))))]
    fn restore(&self, paths: &[PathBuf]) -> io::Result<()> {
        let mut last: std::collections::HashMap<PathBuf, trash::TrashItem> = std::collections::HashMap::new();
        for item in trash::os_limited::list().map_err(io::Error::other)? {
            let from = item.original_parent.join(&item.name);
            if last.get(&from).is_none_or(|held| held.time_deleted <= item.time_deleted) {
                last.insert(from, item);
            }
        }
        let found = paths
            .iter()
            .map(|path| last.remove(Path::new(&plain(path))))
            .collect::<Option<Vec<_>>>()
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "it is no longer in the recycle bin"))?;
        trash::os_limited::restore_all(found).map_err(io::Error::other)
    }

    #[cfg(not(any(windows, all(unix, not(any(target_os = "macos", target_os = "ios", target_os = "android"))))))]
    fn restore(&self, _: &[PathBuf]) -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "this system's bin gives nothing back to a program"))
    }
}
