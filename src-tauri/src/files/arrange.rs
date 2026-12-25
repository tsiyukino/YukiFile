//! Moving many things at once to places worked out for them.
//!
//! One rename is `transfer::relocate`. Two hundred have questions one does
//! not: two may want the same name, one may want a name another is about to
//! give up, a folder may be moving into a folder that has yet to be made.
//! [`check`] answers what can be answered before anything moves, and
//! [`carry_out`] does the moves in an order that works, setting one aside for
//! a moment when they stand in each other's way.
//!
//! It touches nothing itself. Every change goes to the caller as a [`Step`] to
//! perform, so that the caller can write it down and walk it back.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::files::steps::Step;
use crate::files::{names, FileError};

/// One thing and where it is to go. Both paths are the library's.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct Relocation {
    pub from: String,
    pub to: String,
}

/// Whether one path is somewhere under another.
///
/// Folded, because on Windows and on a Mac `Hats/a` is under `hats`.
pub fn beneath(path: &str, folder: &str) -> bool {
    let (path, folder) = (path.to_lowercase(), folder.to_lowercase());
    path.strip_prefix(&folder).is_some_and(|rest| rest.starts_with('/'))
}

fn same(a: &str, b: &str) -> bool {
    a == b || a.to_lowercase() == b.to_lowercase()
}

/// Refuse moves that cannot all be made, before the first is.
pub fn check(root: &Path, moves: &[Relocation]) -> Result<(), FileError> {
    let mut wanted: HashMap<String, &str> = HashMap::new();
    let leaving: HashSet<String> = moves.iter().map(|one| one.from.to_lowercase()).collect();
    for one in moves {
        for part in one.to.split('/') {
            names::check(part)?;
        }
        if wanted.insert(one.to.to_lowercase(), &one.from).is_some() {
            return Err(FileError::Exists(one.to.clone()));
        }
        // A name is free when what has it is leaving, or lies in a folder
        // that is.
        let freed = ancestors(&one.to).chain([one.to.as_str()]).any(|path| leaving.contains(&path.to_lowercase()));
        if !freed && root.join(&one.to).symlink_metadata().is_ok() {
            return Err(FileError::Exists(one.to.clone()));
        }
    }
    Ok(())
}

/// Every folder a path is in, the outermost first.
fn ancestors(path: &str) -> impl Iterator<Item = &str> {
    path.match_indices('/').map(|(at, _)| &path[..at])
}

/// Make the moves, and say where each thing ended up, in the order given.
///
/// `perform` does one step. The place something ends up may be spelled
/// otherwise than asked: where the disk has a folder `Hats` and `hats/cap` was
/// wanted, it is at `Hats/cap`, and that is what the library has to say.
pub fn carry_out<E>(
    root: &Path,
    moves: &[Relocation],
    mut perform: impl FnMut(Step) -> Result<(), E>,
) -> Result<Vec<String>, E> {
    struct Waiting {
        n: usize,
        from: String,
        to: String,
    }
    let mut waiting: Vec<Waiting> = moves
        .iter()
        .enumerate()
        .map(|(n, one)| Waiting { n, from: one.from.clone(), to: one.to.clone() })
        .collect();
    // What is deepest goes first, so that a thing leaves its folder before the
    // folder leaves.
    waiting.sort_by_key(|one| std::cmp::Reverse(one.from.matches('/').count()));

    let mut ended: Vec<String> = moves.iter().map(|one| one.to.clone()).collect();
    let mut folders = Folders { root, spelled: HashSet::new() };

    while !waiting.is_empty() {
        let in_the_way = |one: &Waiting| {
            beneath(&one.to, &one.from)
                || waiting.iter().filter(|other| other.n != one.n).any(|other| {
                    beneath(&other.from, &one.from)
                        || same(&one.to, &other.from)
                        || beneath(&one.to, &other.from)
                        || beneath(&one.to, &other.to)
                })
        };
        let Some(ready) = waiting.iter().position(|one| !in_the_way(one)) else {
            // Each waits for another: two names changing places. One steps
            // aside to the top of the library and goes on from there.
            let one = &mut waiting[0];
            let aside = names::free_in(root, &format!("~moving {}", one.from.rsplit('/').next().unwrap_or("")));
            perform(Step::Moved { from: one.from.clone(), to: aside.clone() })?;
            folders.left(&one.from);
            one.from = aside;
            continue;
        };
        let one = waiting.remove(ready);
        let to = match one.to.rsplit_once('/') {
            Some((folder, name)) => format!("{}/{name}", folders.ready(folder, &mut perform)?),
            None => one.to,
        };
        if one.from != to {
            perform(Step::Moved { from: one.from.clone(), to: to.clone() })?;
            folders.left(&one.from);
        }
        ended[one.n] = to;
    }
    Ok(ended)
}

/// Folders something is about to go into.
struct Folders<'a> {
    root: &'a Path,
    /// Known to be there, spelled as the disk spells them.
    spelled: HashSet<String>,
}

impl Folders<'_> {
    /// See that a folder is there, making what is missing, and say how the
    /// disk spells it.
    fn ready<E>(&mut self, path: &str, perform: &mut impl FnMut(Step) -> Result<(), E>) -> Result<String, E> {
        if self.spelled.contains(path) {
            return Ok(path.to_string());
        }
        let (parent, name) = path.rsplit_once('/').unwrap_or(("", path));
        let parent = if parent.is_empty() { String::new() } else { format!("{}/", self.ready(parent, perform)?) };
        let mut there = format!("{parent}{name}");
        if self.root.join(&there).is_dir() {
            if let Some(name) = as_spelled(&self.root.join(&parent), name) {
                there = format!("{parent}{name}");
            }
        } else {
            perform(Step::Made { path: there.clone() })?;
        }
        self.spelled.insert(there.clone());
        Ok(there)
    }

    fn left(&mut self, path: &str) {
        self.spelled.retain(|folder| !same(folder, path) && !beneath(folder, path));
    }
}

/// The name a folder's own listing has for one of its entries.
fn as_spelled(folder: &Path, name: &str) -> Option<String> {
    let listed: Vec<String> = std::fs::read_dir(folder)
        .ok()?
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();
    if listed.iter().any(|one| one == name) {
        return Some(name.to_string());
    }
    listed.into_iter().find(|one| same(one, name))
}

/// Folders left with nothing in them once things have gone, deepest first.
///
/// Only those the things came out of, and what those were in: an empty folder
/// somebody made on purpose is not this one's business. `keep` says which are
/// something in themselves.
pub fn emptied<E>(
    root: &Path,
    moves: &[Relocation],
    keep: impl Fn(&str) -> Result<bool, E>,
    mut perform: impl FnMut(Step) -> Result<(), E>,
) -> Result<usize, E> {
    let mut left: Vec<&str> = moves.iter().flat_map(|one| ancestors(&one.from)).collect();
    left.sort_unstable_by(|a, b| b.matches('/').count().cmp(&a.matches('/').count()).then(a.cmp(b)));
    left.dedup();
    let mut cleared = 0;
    for folder in left {
        let empty = std::fs::read_dir(root.join(folder)).is_ok_and(|mut entries| entries.next().is_none());
        if empty && !keep(folder)? {
            perform(Step::Cleared { path: folder.to_string() })?;
            cleared += 1;
        }
    }
    Ok(cleared)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::steps::{perform_all, take_back, Bin};
    use std::fs;
    use std::io;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    struct NoBin;
    impl Bin for NoBin {
        fn recycle(&self, _: &[PathBuf]) -> io::Result<()> {
            Err(io::Error::other("no bin"))
        }
        fn restore(&self, _: &[PathBuf]) -> io::Result<()> {
            Err(io::Error::other("no bin"))
        }
    }

    struct Dir(PathBuf);

    impl Dir {
        /// Files at these paths, each holding its own path.
        fn with(files: &[&str]) -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let root = std::env::temp_dir().join(format!("yukifile-arrange-{}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).expect("mkdir");
            for file in files {
                let at = root.join(file);
                fs::create_dir_all(at.parent().expect("parent")).expect("mkdir");
                fs::write(at, file).expect("write");
            }
            Self(root)
        }

        /// Every file, and what it was called to begin with.
        fn files(&self) -> Vec<(String, String)> {
            fn walk(at: &Path, root: &Path, into: &mut Vec<(String, String)>) {
                for entry in fs::read_dir(at).expect("read").flatten() {
                    let path = entry.path();
                    if path.is_dir() {
                        walk(&path, root, into);
                    } else {
                        let name = path.strip_prefix(root).expect("inside").to_string_lossy().replace('\\', "/");
                        into.push((name, fs::read_to_string(&path).expect("read")));
                    }
                }
            }
            let mut found = Vec::new();
            walk(&self.0, &self.0, &mut found);
            found.sort();
            found
        }

        fn arrange(&self, moves: &[(&str, &str)]) -> (Vec<Step>, Vec<String>) {
            let moves = relocations(moves);
            check(&self.0, &moves).expect("check");
            let mut steps = Vec::new();
            let ended = carry_out(&self.0, &moves, |step| {
                perform_all(&self.0, std::slice::from_ref(&step), &NoBin)?;
                steps.push(step);
                Ok::<_, FileError>(())
            })
            .expect("carry out");
            (steps, ended)
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn relocations(moves: &[(&str, &str)]) -> Vec<Relocation> {
        moves.iter().map(|(from, to)| Relocation { from: from.to_string(), to: to.to_string() }).collect()
    }

    fn holding(files: &[(&str, &str)]) -> Vec<(String, String)> {
        files.iter().map(|(at, was)| (at.to_string(), was.to_string())).collect()
    }

    #[test]
    fn two_things_can_change_places() {
        let dir = Dir::with(&["a", "b"]);
        let (steps, _) = dir.arrange(&[("a", "b"), ("b", "a")]);
        assert_eq!(dir.files(), holding(&[("a", "b"), ("b", "a")]));

        take_back(&dir.0, &steps, &NoBin);
        assert_eq!(dir.files(), holding(&[("a", "a"), ("b", "b")]));
    }

    #[test]
    fn a_name_handed_down_a_line_reaches_the_end_of_it() {
        let dir = Dir::with(&["1", "2", "3"]);
        dir.arrange(&[("1", "2"), ("2", "3"), ("3", "4")]);
        assert_eq!(dir.files(), holding(&[("2", "1"), ("3", "2"), ("4", "3")]));
    }

    #[test]
    fn a_folder_can_go_into_a_new_folder_of_its_own_name() {
        let dir = Dir::with(&["Dress/a"]);
        dir.arrange(&[("Dress", "Dress/Dress")]);
        assert_eq!(dir.files(), holding(&[("Dress/Dress/a", "Dress/a")]));
    }

    #[test]
    fn a_thing_leaves_its_folder_before_the_folder_leaves() {
        let dir = Dir::with(&["old/pack/a", "old/pack/b"]);
        dir.arrange(&[("old/pack", "new/pack"), ("old/pack/a", "other/a")]);
        assert_eq!(dir.files(), holding(&[("new/pack/b", "old/pack/b"), ("other/a", "old/pack/a")]));
    }

    #[test]
    fn what_goes_into_a_folder_that_is_arriving_waits_for_it() {
        let dir = Dir::with(&["a", "box/x"]);
        dir.arrange(&[("a", "Crate/a"), ("box", "Crate")]);
        assert_eq!(dir.files(), holding(&[("Crate/a", "a"), ("Crate/x", "box/x")]));
    }

    #[test]
    fn unwrapping_a_folder_takes_its_place() {
        let dir = Dir::with(&["Dress/Dress/a", "Dress/readme"]);
        dir.arrange(&[("Dress/Dress", "Dress"), ("Dress", "Old")]);
        assert_eq!(dir.files(), holding(&[("Dress/a", "Dress/Dress/a"), ("Old/readme", "Dress/readme")]));
    }

    #[test]
    fn two_things_wanting_one_name_are_refused_before_either_moves() {
        let dir = Dir::with(&["a", "b", "c"]);
        for moves in [&[("a", "x"), ("b", "X")][..], &[("a", "c")][..]] {
            assert!(matches!(check(&dir.0, &relocations(moves)), Err(FileError::Exists(_))), "{moves:?}");
        }
        assert!(matches!(check(&dir.0, &relocations(&[("a", "x/../../b")])), Err(FileError::BadName { .. })));
    }

    #[test]
    fn only_folders_it_emptied_are_cleared() {
        let dir = Dir::with(&["old/deep/a", "old/kept/b", "mine/c"]);
        fs::create_dir(dir.0.join("empty")).expect("mkdir");
        let moves = [("old/deep/a", "new/a"), ("mine/c", "new/c")];
        dir.arrange(&moves);

        let cleared = emptied(
            &dir.0,
            &relocations(&moves),
            |folder| Ok::<_, FileError>(folder == "mine"),
            |step| perform_all(&dir.0, &[step], &NoBin),
        );

        assert_eq!(cleared.expect("clear"), 1);
        assert!(!dir.0.join("old/deep").exists() && dir.0.join("old").exists());
        assert!(dir.0.join("empty").exists() && dir.0.join("mine").exists());
    }
}
