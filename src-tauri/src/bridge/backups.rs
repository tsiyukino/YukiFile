//! The copies of this library's database, as a person looks after them.
//!
//! `store::backup` makes and reads them; here they are asked for. None of it
//! is a deed: the list of what can be undone is inside the database, and goes
//! back with it.

use std::path::PathBuf;
use std::sync::Mutex;

use crate::bridge::{BridgeError, Library};
use crate::scan::walk::LIBRARY_DIR;
use crate::store::backup::{self, BackupError, Copy, Why};

/// When the copy this library was opened from was made, if its own database
/// was damaged, in milliseconds since 1970. Told once, to the first who asks.
pub struct Recovered(pub Mutex<Option<i64>>);

/// One copy.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BackupView {
    pub name: String,
    /// When it was made, in milliseconds since 1970.
    pub at: i64,
    pub why: Why,
    pub size: u64,
    /// How many things it knows of, or nothing if it cannot be read.
    pub objects: Option<i64>,
}

fn dir(library: &Library) -> PathBuf {
    library.root().join(LIBRARY_DIR).join(backup::DIR)
}

fn view(library: &Library, copy: Copy) -> BackupView {
    let objects = backup::count(&dir(library), &copy.name).ok();
    BackupView { name: copy.name, at: copy.at * 1000, why: copy.why, size: copy.size, objects }
}

/// Every copy, newest first.
pub fn backup_list_in(library: &Library) -> Result<Vec<BackupView>, BridgeError> {
    Ok(backup::list(&dir(library))?.into_iter().map(|copy| view(library, copy)).collect())
}

/// Copy the library as it is now.
pub fn backup_take_in(library: &Library) -> Result<BackupView, BridgeError> {
    let copy = library.with_connection(|connection| Ok(backup::take(connection, &dir(library), Why::Asked)?))?;
    Ok(view(library, copy))
}

/// Make the library what it was at a copy. Returns the copy made of what it
/// was until now.
pub fn backup_restore_in(library: &Library, name: &str) -> Result<BackupView, BridgeError> {
    let kept = library.with_connection_mut(|connection| Ok(backup::restore(connection, &dir(library), name)?))?;
    Ok(view(library, kept))
}

pub fn backup_remove_in(library: &Library, name: &str) -> Result<(), BridgeError> {
    Ok(backup::remove(&dir(library), name)?)
}

impl From<BackupError> for BridgeError {
    fn from(error: BackupError) -> Self {
        match error {
            BackupError::Missing(name) => Self::NotFound(name),
            BackupError::Damaged(name) => Self::Unreadable(name),
            newer @ BackupError::Newer(_) => Self::BadRequest(newer.to_string()),
            // The path in it is the person's own library, and only the
            // application's own page asks.
            other => Self::NotChanged(other.to_string()),
        }
    }
}

// --- the Tauri surface -------------------------------------------------

#[tauri::command]
pub async fn backup_list(library: tauri::State<'_, Library>) -> Result<Vec<BackupView>, BridgeError> {
    backup_list_in(&library)
}

#[tauri::command]
pub async fn backup_take(library: tauri::State<'_, Library>) -> Result<BackupView, BridgeError> {
    backup_take_in(&library)
}

#[tauri::command]
pub async fn backup_restore(library: tauri::State<'_, Library>, name: String) -> Result<BackupView, BridgeError> {
    backup_restore_in(&library, &name)
}

#[tauri::command]
pub async fn backup_remove(library: tauri::State<'_, Library>, name: String) -> Result<(), BridgeError> {
    backup_remove_in(&library, &name)
}

#[tauri::command]
pub fn backup_recovered(recovered: tauri::State<'_, Recovered>) -> Option<i64> {
    recovered.0.lock().ok().and_then(|mut at| at.take())
}
