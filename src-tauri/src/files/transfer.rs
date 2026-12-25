//! Moving and copying.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use crate::files::{names, FileError};

/// Whether something from outside is copied or taken.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Take {
    Copy,
    Move,
}

/// Put `from` at `to`, on the same volume, without replacing anything.
///
/// Changing only the case of a name is allowed: on Windows the old name and
/// the new one are the same file, which would otherwise look like a collision.
pub fn relocate(from: &Path, to: &Path) -> Result<(), FileError> {
    if to.starts_with(from) && to != from {
        return Err(FileError::IntoItself(name_of(from)));
    }
    if to.symlink_metadata().is_ok() && !same_place(from, to) {
        return Err(FileError::Exists(name_of(to)));
    }
    fs::rename(from, to).map_err(FileError::from)
}

fn same_place(a: &Path, b: &Path) -> bool {
    matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

/// What came in, and how.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Brought {
    /// What it is called in the folder it came to.
    pub name: String,
    /// The original itself was moved, so there is no copy to throw away.
    pub moved: bool,
}

/// Bring something from outside into a folder, and say what it is called there.
///
/// Staged under `staging` and renamed into place, so a copy that fails half
/// way leaves nothing that looks finished. `discard` takes the original away
/// after a move between volumes; it is the recycle bin in the application and
/// something harmless in a test.
pub fn bring_in(
    from: &Path,
    folder: &Path,
    staging: &Path,
    take: Take,
    discard: impl Fn(&Path) -> io::Result<()>,
) -> Result<Brought, FileError> {
    if folder.starts_with(from) {
        return Err(FileError::IntoItself(name_of(from)));
    }
    let name = names::free_in(folder, &name_of(from));
    let target = folder.join(&name);

    if take == Take::Move && fs::rename(from, &target).is_ok() {
        return Ok(Brought { name, moved: true });
    }

    let stage = Stage::new(staging)?;
    let held = stage.0.join(&name);
    copy_tree(from, &held)?;
    fs::rename(&held, &target)?;
    if take == Take::Move {
        discard(from)?;
    }
    Ok(Brought { name, moved: false })
}

/// A folder of our own that goes away however the copy ends.
pub(crate) struct Stage(pub(crate) PathBuf);

impl Stage {
    pub(crate) fn new(under: &Path) -> io::Result<Self> {
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = under.join(format!("{}-{n}", std::process::id()));
        fs::create_dir_all(&path)?;
        Ok(Self(path))
    }
}

impl Drop for Stage {
    fn drop(&mut self) {
        if let Err(error) = fs::remove_dir_all(&self.0) {
            log::warn!("left {} behind: {error}", self.0.display());
        }
    }
}

/// Copy a file or a folder and everything in it.
pub(crate) fn copy_tree(from: &Path, to: &Path) -> Result<(), FileError> {
    if fs::metadata(from)?.is_file() {
        fs::copy(from, to)?;
        return Ok(());
    }
    if fs::symlink_metadata(from)?.is_symlink() {
        return Err(FileError::HoldsLink(name_of(from)));
    }
    fs::create_dir(to)?;
    for item in fs::read_dir(from)? {
        let item = item?;
        copy_tree(&item.path(), &to.join(item.file_name()))?;
    }
    Ok(())
}

fn name_of(path: &Path) -> String {
    path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Dir(PathBuf);

    impl Dir {
        fn new() -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!("yukifile-transfer-{}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            for folder in ["in", "out/pack/inner", "stage"] {
                fs::create_dir_all(path.join(folder)).expect("mkdir");
            }
            fs::write(path.join("out/pack/inner/a.txt"), b"a").expect("write");
            fs::write(path.join("out/one.txt"), b"one").expect("write");
            Self(path)
        }
        fn at(&self, path: &str) -> PathBuf {
            self.0.join(path)
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn relocating_never_replaces() {
        let dir = Dir::new();
        fs::write(dir.at("in/one.txt"), b"theirs").expect("write");

        let refused = relocate(&dir.at("out/one.txt"), &dir.at("in/one.txt"));

        assert!(matches!(refused, Err(FileError::Exists(_))));
        assert_eq!(fs::read(dir.at("in/one.txt")).expect("read"), b"theirs");
        assert!(dir.at("out/one.txt").exists());
    }

    #[test]
    fn a_folder_cannot_go_inside_itself() {
        let dir = Dir::new();
        let refused = relocate(&dir.at("out"), &dir.at("out/pack/out"));
        assert!(matches!(refused, Err(FileError::IntoItself(_))));
    }

    #[test]
    fn changing_only_the_case_is_a_rename() {
        let dir = Dir::new();
        relocate(&dir.at("out/one.txt"), &dir.at("out/ONE.txt")).expect("rename");
        let names: Vec<_> = fs::read_dir(dir.at("out"))
            .expect("read")
            .map(|e| e.expect("entry").file_name().to_string_lossy().into_owned())
            .collect();
        assert!(names.contains(&"ONE.txt".to_string()), "{names:?}");
    }

    #[test]
    fn copying_in_keeps_the_original_and_leaves_no_stage() {
        let dir = Dir::new();
        let never = |_: &Path| -> io::Result<()> { panic!("a copy discards nothing") };

        let name = bring_in(&dir.at("out/pack"), &dir.at("in"), &dir.at("stage"), Take::Copy, never).expect("copy");
        let again = bring_in(&dir.at("out/pack"), &dir.at("in"), &dir.at("stage"), Take::Copy, never).expect("copy");

        assert_eq!((name.name.as_str(), again.name.as_str()), ("pack", "pack (2)"));
        assert_eq!(fs::read(dir.at("in/pack (2)/inner/a.txt")).expect("read"), b"a");
        assert!(dir.at("out/pack/inner/a.txt").exists());
        assert_eq!(fs::read_dir(dir.at("stage")).expect("read").count(), 0);
    }

    #[test]
    fn moving_in_takes_the_original() {
        let dir = Dir::new();
        let brought =
            bring_in(&dir.at("out/one.txt"), &dir.at("in"), &dir.at("stage"), Take::Move, |_| Ok(())).expect("move");
        assert!(brought.moved);
        assert!(dir.at("in/one.txt").exists());
        assert!(!dir.at("out/one.txt").exists());
    }

    #[test]
    fn a_copy_that_fails_leaves_nothing_in_the_library() {
        let dir = Dir::new();
        let missing = bring_in(&dir.at("out/none"), &dir.at("in"), &dir.at("stage"), Take::Copy, |_| Ok(()));
        assert!(matches!(missing, Err(FileError::Io(_))));
        assert_eq!(fs::read_dir(dir.at("in")).expect("read").count(), 0);
        assert_eq!(fs::read_dir(dir.at("stage")).expect("read").count(), 0);
    }
}
