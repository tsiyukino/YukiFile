//! A library with a schema and a folder of its own, for tests that change
//! both. Each test crate uses the parts it needs.
#![allow(dead_code)]

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use rusqlite::Connection;
use yukifile::bridge::objects::{object_create_in, NewObject, PathAt};
use yukifile::bridge::Library;
use yukifile::files::steps::Bin;
use yukifile::store::{paths, schema};

/// A recycle bin for tests: the real one belongs to whoever runs them.
///
/// Things thrown away lie in a folder, each with the place it came from, so
/// they can come back. A name with `stuck` in it cannot be thrown away.
pub struct FolderBin {
    folder: PathBuf,
    held: Mutex<Vec<(PathBuf, PathBuf)>>,
}

impl Bin for FolderBin {
    fn recycle(&self, paths: &[PathBuf]) -> io::Result<()> {
        let mut held = self.held.lock().expect("lock");
        for path in paths {
            if path.to_string_lossy().contains("stuck") {
                return Err(io::Error::other("the bin is full"));
            }
            let kept = self.folder.join(format!("{}", held.len()));
            fs::rename(path, &kept)?;
            held.push((path.clone(), kept));
        }
        Ok(())
    }

    fn restore(&self, paths: &[PathBuf]) -> io::Result<()> {
        let held = self.held.lock().expect("lock");
        for path in paths {
            let last = held.iter().rev().find(|(from, kept)| from == path && kept.exists());
            let (_, kept) = last.ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "not in the bin"))?;
            fs::rename(kept, path)?;
        }
        Ok(())
    }
}

pub struct Place {
    pub library: Library,
    /// Beside the library, for what comes from outside it.
    pub outside: PathBuf,
    base: PathBuf,
}

impl Place {
    pub fn new() -> Self {
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!("yukifile-place-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let [root, outside, folder] = ["library", "outside", "bin"].map(|name| base.join(name));
        for made in [&root, &outside, &folder] {
            fs::create_dir_all(made).expect("mkdir");
        }

        let mut connection = Connection::open_in_memory().expect("open");
        schema::migrate(&mut connection).expect("migrate");
        connection.pragma_update(None, "foreign_keys", true).expect("foreign keys");
        let library = Library::new(&root, connection)
            .expect("library")
            .throwing_into(FolderBin { folder, held: Mutex::default() });
        Self { library, outside, base }
    }

    pub fn root(&self) -> &Path {
        self.library.root()
    }

    /// Write a file into the library, making the folders it needs.
    pub fn file(&self, path: &str, bytes: &[u8]) -> &Self {
        let at = self.root().join(path);
        fs::create_dir_all(at.parent().expect("parent")).expect("mkdir");
        fs::write(at, bytes).expect("write");
        self
    }

    pub fn has(&self, path: &str) -> bool {
        self.root().join(path).exists()
    }

    /// An object sitting at these paths. Folders are told apart by asking.
    pub fn object(&self, at: &[&str]) -> i64 {
        let paths = at
            .iter()
            .map(|path| PathAt {
                path: path.to_string(),
                kind: if self.root().join(path).is_dir() { "folder" } else { "file" }.to_string(),
            })
            .collect();
        object_create_in(&self.library, NewObject { paths, ..Default::default() })
            .expect("create")
            .parse()
            .expect("id")
    }

    pub fn paths_of(&self, object: i64) -> Vec<String> {
        self.library.with_connection(|c| Ok(paths::of_object(c, object)?)).expect("paths")
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}
