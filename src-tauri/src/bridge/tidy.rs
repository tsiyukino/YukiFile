//! What a library gathers over the years and nobody needs: folders with
//! nothing in them, entries whose files are gone, one product entered twice.
//!
//! Each is found by one command and dealt with by another, so that a person
//! sees the list before anything goes.

use std::collections::HashSet;

use crate::bridge::files::{counted, entry};
use crate::bridge::{BridgeError, Library};
use crate::files::steps::Step;
use crate::scan::walk::{self, Kind};
use crate::store::{merge, paths, values};

/// Folders with no file anywhere under them, the outermost of each only.
///
/// One the library knows as a thing is left out: a person made an entry of it
/// and may be about to fill it.
pub fn folder_empty_in(library: &Library) -> Result<Vec<String>, BridgeError> {
    let walked = walk::walk(library.root());
    let recorded = library.with_connection(|connection| Ok(paths::known(connection)?))?;

    // Everything above a file, a recorded path or a place that could not be
    // read holds something, or might.
    let unreadable = walked.trouble.iter().filter_map(|trouble| {
        let inside = trouble.path.strip_prefix(library.root()).ok()?;
        Some(inside.to_string_lossy().replace('\\', "/"))
    });
    let mut full: HashSet<String> = HashSet::new();
    let kept = walked
        .entries
        .iter()
        .filter(|entry| entry.kind == Kind::File)
        .map(|entry| entry.path.clone())
        .chain(recorded.into_iter().map(|known| known.path))
        .chain(unreadable);
    for path in kept {
        full.extend(path.match_indices('/').map(|(at, _)| path[..at].to_string()));
        full.insert(path);
    }

    let mut empty: Vec<String> = Vec::new();
    for entry in walked.entries.iter().filter(|entry| entry.kind == Kind::Folder && !full.contains(&entry.path)) {
        // A folder is walked before what is in it.
        if !empty.iter().rev().any(|outer| entry.path.starts_with(&format!("{outer}/"))) {
            empty.push(entry.path.clone());
        }
    }
    Ok(empty)
}

/// Take empty folders away, with the empty folders in them. Returns how many
/// of those asked for went.
///
/// Looked at again rather than trusted: one that has something in it by now
/// stays.
pub fn folder_clear_in(library: &Library, folders: &[String]) -> Result<usize, BridgeError> {
    let still: HashSet<String> = folder_empty_in(library)?.into_iter().collect();
    let mut steps = Vec::new();
    let going: Vec<String> = folders.iter().filter(|folder| still.contains(*folder)).cloned().collect();
    for folder in &going {
        let at = entry(library, folder)?;
        let mut within: Vec<String> =
            walk::walk(&at.absolute).entries.into_iter().map(|inner| format!("{folder}/{}", inner.path)).collect();
        // Walked parents first, and a folder goes after what is in it.
        within.reverse();
        within.push(folder.clone());
        steps.extend(within.into_iter().map(|path| Step::Cleared { path }));
    }
    library.act("folder.clear", |_, note| {
        counted(note, &going);
        note.perform_all(steps)
    })?;
    Ok(going.len())
}

/// Objects that sit nowhere and hold nothing: what is left when files go.
///
/// Returned as strings, like every id the page is given.
pub fn object_placeless_in(library: &Library) -> Result<Vec<String>, BridgeError> {
    library.with_connection(|connection| {
        Ok(paths::placeless(connection)?.into_iter().map(|id| id.to_string()).collect())
    })
}

/// Let go of many objects at once. Files stay where they are.
pub fn objects_forget_in(library: &Library, ids: &[i64]) -> Result<usize, BridgeError> {
    library.act("objects.forget", |transaction, note| {
        let mut forgotten = 0;
        if let [only] = ids {
            note.about(transaction, *only)?;
        }
        for &id in ids {
            forgotten += usize::from(values::forget_object(transaction, id)?);
        }
        note.say("count", forgotten);
        Ok(forgotten)
    })
}

/// Make one object of several: the first, knowing what the others knew.
pub fn objects_merge_in(library: &Library, into: i64, from: &[i64]) -> Result<(), BridgeError> {
    library.act("objects.merge", |transaction, note| {
        crate::bridge::objects::require_object(transaction, into)?;
        note.about(transaction, into)?.say("count", from.iter().filter(|&&id| id != into).count());
        for &id in from {
            crate::bridge::objects::require_object(transaction, id)?;
            merge::absorb(transaction, into, id)?;
        }
        Ok(())
    })
}

/// Folders with nothing in them.
#[tauri::command]
pub async fn folder_empty(library: tauri::State<'_, Library>) -> Result<Vec<String>, BridgeError> {
    folder_empty_in(&library)
}

/// Take empty folders away.
#[tauri::command]
pub async fn folder_clear(library: tauri::State<'_, Library>, folders: Vec<String>) -> Result<usize, BridgeError> {
    folder_clear_in(&library, &folders)
}

/// Objects whose files are all gone.
#[tauri::command]
pub fn object_placeless(library: tauri::State<'_, Library>) -> Result<Vec<String>, BridgeError> {
    object_placeless_in(&library)
}

/// Let go of many objects.
#[tauri::command]
pub fn objects_forget(library: tauri::State<'_, Library>, ids: Vec<String>) -> Result<usize, BridgeError> {
    objects_forget_in(&library, &crate::bridge::bulk::parse_ids(&ids)?)
}

/// Make one object of several.
#[tauri::command]
pub fn objects_merge(library: tauri::State<'_, Library>, into: String, from: Vec<String>) -> Result<(), BridgeError> {
    objects_merge_in(&library, crate::bridge::commands::parse_id(&into)?, &crate::bridge::bulk::parse_ids(&from)?)
}
