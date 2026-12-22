//! Files that are the same file twice.
//!
//! Three passes, each cheaper than the one it saves: sizes come from the walk
//! for free, the head of a file settles most of what shares a size, and only
//! what survives both is read whole. A library of large archives is mostly
//! distinct sizes, so most of it is never opened.

use std::collections::BTreeMap;
use std::io::{self, Read};
use std::path::Path;

use crate::commands::hash;
use crate::scan::walk::{Entry, Kind};

/// How much of a file the second pass reads.
const HEAD: u64 = 64 * 1024;

/// One set of identical files.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Group {
    pub size: u64,
    /// Library-relative, sorted.
    pub paths: Vec<String>,
}

impl Group {
    /// What removing all but one would free.
    pub fn wasted(&self) -> u64 {
        self.size * (self.paths.len() as u64).saturating_sub(1)
    }
}

/// Every set of identical files at least `smallest` bytes long, the most
/// wasteful first, and the files that could not be read.
pub fn find(root: &Path, entries: &[Entry], smallest: u64) -> (Vec<Group>, Vec<String>) {
    let mut by_size: BTreeMap<u64, Vec<String>> = BTreeMap::new();
    for entry in entries.iter().filter(|entry| entry.kind == Kind::File) {
        if let Some(size) = entry.size.filter(|size| *size >= smallest.max(1)) {
            by_size.entry(size).or_default().push(entry.path.clone());
        }
    }

    let mut unreadable = Vec::new();
    let mut groups = Vec::new();
    for (size, paths) in by_size.into_iter().filter(|(_, paths)| paths.len() > 1) {
        for alike in split(paths, |path| head_of(&root.join(path)), &mut unreadable) {
            if size <= HEAD {
                groups.push(Group { size, paths: alike });
                continue;
            }
            for same in split(alike, |path| hash::of_file(&root.join(path)), &mut unreadable) {
                groups.push(Group { size, paths: same });
            }
        }
    }
    groups.sort_by(|a, b| b.wasted().cmp(&a.wasted()).then_with(|| a.paths.cmp(&b.paths)));
    (groups, unreadable)
}

/// Split paths by a key, dropping whatever ends up alone.
fn split(
    paths: Vec<String>,
    key: impl Fn(&str) -> io::Result<String>,
    unreadable: &mut Vec<String>,
) -> Vec<Vec<String>> {
    let mut by_key: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for path in paths {
        match key(&path) {
            Ok(key) => by_key.entry(key).or_default().push(path),
            Err(error) => {
                log::warn!("cannot compare {path}: {error}");
                unreadable.push(path);
            }
        }
    }
    by_key.into_values().filter(|paths| paths.len() > 1).collect()
}

fn head_of(path: &Path) -> io::Result<String> {
    let mut head = Vec::new();
    std::fs::File::open(path)?.take(HEAD).read_to_end(&mut head)?;
    Ok(blake3::hash(&head).to_hex().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::walk;
    use std::fs;
    use std::sync::atomic::{AtomicU32, Ordering};

    fn found(files: &[(&str, Vec<u8>)], smallest: u64) -> Vec<Group> {
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!("yukifile-dupes-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for (path, bytes) in files {
            let at = root.join(path);
            fs::create_dir_all(at.parent().expect("parent")).expect("mkdir");
            fs::write(at, bytes).expect("write");
        }
        let (groups, unreadable) = find(&root, &walk::walk(&root).entries, smallest);
        fs::remove_dir_all(&root).expect("clean");
        assert!(unreadable.is_empty());
        groups
    }

    #[test]
    fn the_same_bytes_in_two_places_are_one_group() {
        let groups = found(&[("a/x.zip", vec![1; 10]), ("b/y.zip", vec![1; 10]), ("c.zip", vec![2; 10])], 1);
        assert_eq!(groups, [Group { size: 10, paths: vec!["a/x.zip".into(), "b/y.zip".into()] }]);
    }

    #[test]
    fn files_that_only_begin_alike_are_not_duplicates() {
        let mut other = vec![7u8; HEAD as usize + 100];
        *other.last_mut().expect("not empty") = 8;
        let groups = found(&[("a", vec![7; HEAD as usize + 100]), ("b", other)], 1);
        assert!(groups.is_empty(), "{groups:?}");
    }

    #[test]
    fn the_most_wasteful_comes_first_and_small_ones_are_left_out() {
        let groups = found(
            &[
                ("s1", vec![1; 5]), ("s2", vec![1; 5]),
                ("m1", vec![2; 50]), ("m2", vec![2; 50]),
                ("l1", vec![3; 40]), ("l2", vec![3; 40]), ("l3", vec![3; 40]),
            ],
            10,
        );
        assert_eq!(groups.iter().map(Group::wasted).collect::<Vec<_>>(), [80, 50]);
    }

    #[test]
    fn empty_files_are_never_duplicates() {
        assert!(found(&[("a", vec![]), ("b", vec![])], 0).is_empty());
    }
}
