//! What a command did to the disk, one thing at a time, and the way back.
//!
//! The other half of `store::deeds`: rows say what the library knew before, a
//! step says what the disk was like. Each has one opposite, so walking a list
//! backwards through the opposites undoes it, and nothing here deletes: what
//! arrived leaves to the recycle bin, and what left comes back out of it.

use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::files::transfer::relocate;
use crate::files::FileError;

/// One change to the disk.
///
/// Paths are the library's, except where something came from outside it: then
/// the place it came from is written out whole.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "step", rename_all = "snake_case")]
pub enum Step {
    Moved { from: String, to: String },
    /// An empty folder was made.
    Made { path: String },
    /// An empty folder was taken away.
    Cleared { path: String },
    /// Something came in: copied from outside, or unpacked.
    Arrived { path: String },
    /// Something went to the recycle bin.
    Left { path: String },
}

impl Step {
    pub fn reversed(&self) -> Self {
        match self.clone() {
            Self::Moved { from, to } => Self::Moved { from: to, to: from },
            Self::Made { path } => Self::Cleared { path },
            Self::Cleared { path } => Self::Made { path },
            Self::Arrived { path } => Self::Left { path },
            Self::Left { path } => Self::Arrived { path },
        }
    }
}

/// Where things go when they are thrown away, and where they come back from.
///
/// The system's in the application. A test has its own, because the real one
/// belongs to whoever is running it. Both take several at once: asking the
/// system for one thing out of a full bin means listing the whole of it, and
/// two hundred files one at a time would list it two hundred times.
pub trait Bin: Send + Sync {
    fn recycle(&self, paths: &[PathBuf]) -> io::Result<()>;
    /// Put back what was last recycled from each of these places, or, when one
    /// of them is no longer there to put back, nothing.
    fn restore(&self, paths: &[PathBuf]) -> io::Result<()>;
}

/// Do several, or none: a step that fails takes back the ones before it.
pub fn perform_all(root: &Path, steps: &[Step], bin: &dyn Bin) -> Result<(), FileError> {
    let mut done = 0;
    for run in runs(steps) {
        if let Err(error) = perform(root, run, bin) {
            take_back(root, &steps[..done], bin);
            return Err(error);
        }
        done += run.len();
    }
    Ok(())
}

/// Walk back over steps that were done. What cannot be taken back is logged:
/// this runs when something else already failed, and that is what the person
/// is told.
pub fn take_back(root: &Path, done: &[Step], bin: &dyn Bin) {
    let back: Vec<Step> = done.iter().rev().map(Step::reversed).collect();
    for run in runs(&back) {
        if let Err(error) = perform(root, run, bin) {
            log::error!("could not take back {} steps from {:?}: {error}", run.len(), run.first());
        }
    }
}

/// Steps the bin can do together, and every other step by itself.
fn runs(steps: &[Step]) -> impl Iterator<Item = &[Step]> {
    steps.chunk_by(|a, b| {
        matches!((a, b), (Step::Left { .. }, Step::Left { .. }) | (Step::Arrived { .. }, Step::Arrived { .. }))
    })
}

/// Do one run. A run the bin gave up on part way is put back as it was.
fn perform(root: &Path, run: &[Step], bin: &dyn Bin) -> Result<(), FileError> {
    let at = |path: &str| root.join(path);
    let there = |path: &Path| path.symlink_metadata().is_ok();
    let places: Vec<PathBuf> = run
        .iter()
        .filter_map(|step| match step {
            Step::Left { path } | Step::Arrived { path } => Some(at(path)),
            _ => None,
        })
        .collect();

    match run.first() {
        None => Ok(()),
        Some(Step::Moved { from, to }) => relocate(&at(from), &at(to)),
        Some(Step::Made { path }) => match std::fs::create_dir(at(path)) {
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists && at(path).is_dir() => Ok(()),
            outcome => Ok(outcome?),
        },
        // Something was put in it since: then it is not ours to take away.
        Some(Step::Cleared { path }) => match std::fs::remove_dir(at(path)) {
            Err(_) if !at(path).exists() || holds_something(&at(path)) => Ok(()),
            outcome => Ok(outcome?),
        },
        Some(Step::Arrived { .. }) => {
            if let Some(taken) = places.iter().find(|place| there(place)) {
                return Err(FileError::Exists(name_of(taken)));
            }
            bin.restore(&places).map_err(|error| {
                let back: Vec<PathBuf> = places.iter().filter(|place| there(place)).cloned().collect();
                undone_or_logged(&back, |back| bin.recycle(back));
                FileError::from(error)
            })
        }
        Some(Step::Left { .. }) => bin.recycle(&places).map_err(|error| {
            let gone: Vec<PathBuf> = places.iter().filter(|place| !there(place)).cloned().collect();
            undone_or_logged(&gone, |gone| bin.restore(gone));
            FileError::from(error)
        }),
    }
}

fn undone_or_logged(places: &[PathBuf], way_back: impl Fn(&[PathBuf]) -> io::Result<()>) {
    if places.is_empty() {
        return;
    }
    if let Err(error) = way_back(places) {
        log::error!("the bin stopped part way and {} things stay as it left them: {error}", places.len());
    }
}

fn holds_something(folder: &Path) -> bool {
    std::fs::read_dir(folder).is_ok_and(|mut entries| entries.next().is_some())
}

fn name_of(path: &Path) -> String {
    path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Mutex;

    /// Holds what it is given, and gives up at a name that says so.
    #[derive(Default)]
    struct Pocket(Mutex<Vec<(PathBuf, Vec<u8>)>>);

    impl Bin for Pocket {
        fn recycle(&self, paths: &[PathBuf]) -> io::Result<()> {
            for path in paths {
                if name_of(path) == "stuck" {
                    return Err(io::Error::other("in use"));
                }
                let bytes = fs::read(path)?;
                fs::remove_file(path)?;
                self.0.lock().expect("lock").push((path.clone(), bytes));
            }
            Ok(())
        }
        fn restore(&self, paths: &[PathBuf]) -> io::Result<()> {
            let mut held = self.0.lock().expect("lock");
            for path in paths {
                let n = held.iter().rposition(|(from, _)| from == path).ok_or(io::ErrorKind::NotFound)?;
                fs::write(path, held.remove(n).1)?;
            }
            Ok(())
        }
    }

    fn left(path: &str) -> Step {
        Step::Left { path: path.into() }
    }

    fn folder(name: &str) -> PathBuf {
        let at = std::env::temp_dir().join(format!("yukifile-steps-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&at);
        fs::create_dir_all(&at).expect("mkdir");
        at
    }

    fn moved(from: &str, to: &str) -> Step {
        Step::Moved { from: from.into(), to: to.into() }
    }

    #[test]
    fn a_failure_part_way_leaves_everything_where_it_was() {
        let root = folder("rollback");
        fs::write(root.join("a"), b"a").expect("write");
        let steps = [Step::Made { path: "new".into() }, moved("a", "new/a"), moved("missing", "new/b")];

        assert!(perform_all(&root, &steps, &Pocket::default()).is_err());

        assert!(root.join("a").exists() && !root.join("new").exists());
        fs::remove_dir_all(root).expect("clean");
    }

    #[test]
    fn a_folder_somebody_used_since_stays() {
        let root = folder("used");
        perform_all(&root, &[Step::Made { path: "new".into() }], &Pocket::default()).expect("make");
        fs::write(root.join("new/theirs"), b"x").expect("write");
        take_back(&root, &[Step::Made { path: "new".into() }], &Pocket::default());
        assert!(root.join("new/theirs").exists());
        fs::remove_dir_all(root).expect("clean");
    }

    #[test]
    fn a_bin_that_stops_part_way_gives_back_what_it_took() {
        let root = folder("part-way");
        for name in ["a", "b", "stuck"] {
            fs::write(root.join(name), name).expect("write");
        }
        let bin = Pocket::default();

        assert!(perform_all(&root, &[left("a"), left("b"), left("stuck")], &bin).is_err());

        assert!(["a", "b", "stuck"].iter().all(|name| root.join(name).exists()));
        fs::remove_dir_all(root).expect("clean");
    }

    #[test]
    fn what_was_recycled_comes_back_as_it_was() {
        let root = folder("back");
        fs::write(root.join("a"), b"first").expect("write");
        let bin = Pocket::default();
        perform_all(&root, &[left("a")], &bin).expect("recycle");
        assert!(!root.join("a").exists());

        perform_all(&root, &[left("a").reversed()], &bin).expect("restore");

        assert_eq!(fs::read(root.join("a")).expect("read"), b"first");
        fs::remove_dir_all(root).expect("clean");
    }

    #[test]
    fn nothing_comes_back_over_something_newer() {
        let root = folder("newer");
        fs::write(root.join("a"), b"old").expect("write");
        let bin = Pocket::default();
        perform_all(&root, &[left("a")], &bin).expect("recycle");
        fs::write(root.join("a"), b"new").expect("write");

        assert!(matches!(perform_all(&root, &[left("a").reversed()], &bin), Err(FileError::Exists(_))));

        assert_eq!(fs::read(root.join("a")).expect("read"), b"new");
        fs::remove_dir_all(root).expect("clean");
    }

    #[test]
    fn every_step_reversed_twice_is_itself() {
        for step in [
            moved("a", "b"),
            Step::Made { path: "a".into() },
            Step::Cleared { path: "a".into() },
            Step::Arrived { path: "a".into() },
            left("a"),
        ] {
            assert_eq!(step.reversed().reversed(), step);
        }
    }
}
