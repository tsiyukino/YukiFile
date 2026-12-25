//! A person changing the files themselves.
//!
//! The other half of `objects`: that module edits what the library says about
//! a thing, this one moves the thing. Every operation here does both, because
//! a rename that the library learns about at the next rescan is a rename that
//! loses the object if the rescan guesses wrong.
//!
//! Each runs as one deed (`bridge::deeds`): the files move while the rows are
//! still uncommitted, and whatever refuses puts back what was already done.

use std::path::{Path, PathBuf};

use rusqlite::Connection;

use crate::bridge::deeds::Note;
use crate::bridge::objects::taken_or_storage;
use crate::bridge::{BridgeError, Library};
use crate::commands::archive;
use crate::files::duplicates::{self, Group};
use crate::files::transfer::{self, Take};
use crate::files::steps::Step;
use crate::files::{arrange, desktop, names, FileError};
use crate::scan::walk::{self, LIBRARY_DIR};
use crate::store::{edges, filing, paths, values};

/// Where a copy from outside is put together before it is moved into place.
pub(crate) const INCOMING: &str = "incoming";

/// A place on the disk, spelled both ways.
pub(crate) struct Spot {
    /// Library-relative.
    pub(crate) path: String,
    pub(crate) absolute: PathBuf,
}

/// The entry at a path, without following it if it is a link.
///
/// `Library::resolve` answers "where does this lead", which is right for
/// reading and wrong here: recycling a link must not recycle what it points
/// at. So the folder is resolved and the last name is left as written.
pub(crate) fn entry(library: &Library, path: &str) -> Result<Spot, BridgeError> {
    let (parent, name) = path.rsplit_once('/').unwrap_or(("", path));
    if name.is_empty() || name == "." || name == ".." {
        return Err(BridgeError::BadRequest(format!("{path:?} does not name a file")));
    }
    let absolute = folder(library, parent)?.absolute.join(name);
    absolute.symlink_metadata().map_err(|error| BridgeError::from_io(error, path))?;
    not_ours(path)?;
    Ok(Spot { path: path.to_string(), absolute })
}

/// A folder in the library; an empty path is the library itself.
pub(crate) fn folder(library: &Library, path: &str) -> Result<Spot, BridgeError> {
    not_ours(path)?;
    let absolute = if path.is_empty() { library.root().to_path_buf() } else { library.resolve(path)? };
    if !absolute.is_dir() {
        return Err(BridgeError::BadRequest(format!("{path:?} is not a folder")));
    }
    Ok(Spot { path: path.to_string(), absolute })
}

/// Refuse the library's own data. Compared folded: Windows opens
/// `.YUKIFILE` as happily as `.yukifile`.
pub(crate) fn not_ours(path: &str) -> Result<(), BridgeError> {
    if path.split(['/', '\\']).any(|part| part.eq_ignore_ascii_case(LIBRARY_DIR)) {
        return Err(BridgeError::OutsideLibrary(path.to_string()));
    }
    Ok(())
}

pub(crate) fn child(parent: &str, name: &str) -> String {
    if parent.is_empty() { name.to_string() } else { format!("{parent}/{name}") }
}

/// Move one thing on the disk and in the library.
fn relocated(transaction: &Connection, note: &mut Note<'_>, from: &str, to: &str) -> Result<(), BridgeError> {
    note.perform(Step::Moved { from: from.to_string(), to: to.to_string() })?;
    move_rows(transaction, from, to)?;
    filing::refile(transaction, from, to)?;
    Ok(())
}

/// Say that what was at `from` is at `to`.
///
/// Nothing is on the disk at `to`, or the file could not have gone there, and
/// the library may still have a missing thing written down in that place.
/// Then it is refused by name rather than as a broken database.
pub(crate) fn move_rows(transaction: &Connection, from: &str, to: &str) -> Result<(), BridgeError> {
    paths::move_tree(transaction, from, to).map_err(|error| taken_or_storage(error, to))?;
    Ok(())
}

/// Give a file or folder another name, where it is. Returns its new path.
pub fn file_rename_in(library: &Library, path: &str, name: &str) -> Result<String, BridgeError> {
    entry(library, path)?;
    names::check(name)?;
    let to = child(path.rsplit_once('/').map_or("", |(parent, _)| parent), name);
    library.act("file.rename", |transaction, note| {
        note.say("name", last(path)).say("to", name).say("path", to.as_str());
        relocated(transaction, note, path, &to)
    })?;
    Ok(to)
}

/// Put files and folders into another folder. Returns their new paths.
///
/// Every collision is looked for before anything moves, so asking for ten and
/// having one refused leaves all ten where they were.
pub fn file_move_in(library: &Library, moving: &[String], into: &str) -> Result<Vec<String>, BridgeError> {
    let target = folder(library, into)?;
    let spots = moving.iter().map(|path| entry(library, path)).collect::<Result<Vec<_>, _>>()?;
    for spot in &spots {
        let name = last(&spot.path);
        if target.absolute.starts_with(&spot.absolute) {
            return Err(FileError::IntoItself(name.to_string()).into());
        }
        if target.absolute.join(name).symlink_metadata().is_ok() {
            return Err(FileError::Exists(child(into, name)).into());
        }
    }
    library.act("file.move", |transaction, note| {
        note.say("into", into);
        counted(note, moving);
        spots
            .iter()
            .map(|spot| {
                let to = child(into, last(&spot.path));
                relocated(transaction, note, &spot.path, &to)?;
                Ok(to)
            })
            .collect()
    })
}

/// Say how many things it was done to, and which when it was one.
pub(crate) fn counted(note: &mut Note<'_>, paths: &[String]) {
    note.say("count", paths.len());
    if let [only] = paths {
        note.say("name", last(only));
    }
}

pub(crate) fn last(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// Make an empty folder. Returns its path.
pub fn folder_create_in(library: &Library, under: &str, name: &str) -> Result<String, BridgeError> {
    let parent = folder(library, under)?;
    names::check(name)?;
    if parent.absolute.join(name).symlink_metadata().is_ok() {
        return Err(FileError::Exists(name.to_string()).into());
    }
    let path = child(under, name);
    library.act("folder.create", |_, note| {
        note.say("name", name).say("path", path.as_str());
        note.perform(Step::Made { path: path.clone() })
    })?;
    Ok(path)
}

/// Bring files and folders from outside into the library.
///
/// The copying happens before the deed is written down, not inside it: it can
/// take minutes, and the library would answer nobody meanwhile. If one of
/// several fails, those already in stay and can be undone.
pub fn file_bring_in(
    library: &Library,
    from: &[String],
    into: &str,
    take: Take,
) -> Result<Vec<String>, BridgeError> {
    let target = folder(library, into)?;
    let staging = library.root().join(LIBRARY_DIR).join(INCOMING);
    let discard = |path: &Path| library.bin().recycle(&[path.to_path_buf()]);
    let mut arrived = Vec::new();
    let mut steps = Vec::new();

    let outcome = from.iter().try_for_each(|source| {
        let source =
            Path::new(source).canonicalize().map_err(|error| BridgeError::from_io(error, source))?;
        if source.starts_with(library.root()) {
            return Err(BridgeError::BadRequest("that is already in the library; move it instead".to_string()));
        }
        let brought = transfer::bring_in(&source, &target.absolute, &staging, take, discard)?;
        let path = child(into, &brought.name);
        let original = source.to_string_lossy().into_owned();
        if brought.moved {
            steps.push(Step::Moved { from: original, to: path.clone() });
        } else {
            steps.push(Step::Arrived { path: path.clone() });
            if take == Take::Move {
                steps.push(Step::Left { path: original });
            }
        }
        arrived.push(path);
        Ok(())
    });

    library.act("file.bring", |_, note| {
        note.say("into", into);
        counted(note, &arrived);
        steps.into_iter().for_each(|step| note.did(step));
        Ok(())
    })?;
    outcome.map(|()| arrived)
}

/// What recycling did.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct RecycleView {
    pub recycled: usize,
    /// Objects forgotten because nothing of them is left.
    pub forgotten: usize,
}

/// Send files and folders to the recycle bin.
///
/// With `forget`, an object that had only these places goes too. Without it
/// the object stays with no location, which is what a person tidying the disk
/// wants: what they wrote about the thing outlives the file. An object holding
/// others is never forgotten this way; it is a grouping, not a file.
pub fn file_recycle_in(library: &Library, recycling: &[String], forget: bool) -> Result<RecycleView, BridgeError> {
    let spots = recycling.iter().map(|path| entry(library, path)).collect::<Result<Vec<_>, _>>()?;
    // What lies in a folder of the same list goes with the folder.
    let going: Vec<String> = spots
        .iter()
        .filter(|one| !spots.iter().any(|other| arrange::beneath(&one.path, &other.path)))
        .map(|spot| spot.path.clone())
        .collect();

    library.act("file.recycle", |transaction, note| {
        counted(note, &going);
        note.perform_all(going.iter().map(|path| Step::Left { path: path.clone() }).collect())?;
        let mut forgotten = 0;
        for path in &going {
            forgotten += forget_places(transaction, path, forget)?;
        }
        note.say("forgotten", forgotten);
        Ok(RecycleView { recycled: going.len(), forgotten })
    })
}

fn forget_places(connection: &rusqlite::Connection, path: &str, forget: bool) -> Result<usize, BridgeError> {
    let mut forgotten = 0;
    for object in paths::forget_tree(connection, path)? {
        if forget
            && paths::of_object(connection, object)?.is_empty()
            && edges::from(connection, object, Some(filing::CONTAINS))?.is_empty()
        {
            values::forget_object(connection, object)?;
            forgotten += 1;
        }
    }
    Ok(forgotten)
}

/// What the duplicate search found.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct DuplicatesView {
    pub groups: Vec<Group>,
    /// What keeping one of each would free.
    pub wasted: u64,
    pub unreadable: Vec<String>,
}

/// Every file the library holds twice, at least `smallest` bytes long.
pub fn file_duplicates_in(library: &Library, smallest: u64) -> DuplicatesView {
    let walked = walk::walk(library.root());
    let (groups, unreadable) = duplicates::find(library.root(), &walked.entries, smallest);
    DuplicatesView { wasted: groups.iter().map(Group::wasted).sum(), groups, unreadable }
}

/// Where the file to open is, taking it out of its archive first if it is in
/// one. `under` is where such copies go.
pub fn openable(library: &Library, path: &str, member: Option<&str>, under: &Path) -> Result<PathBuf, BridgeError> {
    let resolved = library.resolve(path)?;
    let Some(member) = member else { return Ok(resolved) };

    // The disk may refuse the name the archive holds; the copy's need not be
    // the same one.
    let name = names::nearest(last(member));
    let key = blake3::hash(format!("{}\n{member}", resolved.display()).as_bytes()).to_hex();
    let folder = under.join(&key[..16]);
    std::fs::create_dir_all(&folder).map_err(|error| BridgeError::from(FileError::from(error)))?;
    let target = folder.join(name);
    archive::extract_member(&resolved, member, &target).map_err(|error| BridgeError::from_archive(error, path))?;
    Ok(target)
}

/// Where copies made for opening go. Emptied at startup, not at exit: the
/// program that opened one may outlive this one.
pub fn opened_dir() -> PathBuf {
    std::env::temp_dir().join("yukifile-opened")
}

/// Open something with the program the system opens it with.
#[tauri::command]
pub async fn file_open(
    library: tauri::State<'_, Library>,
    path: String,
    member: Option<String>,
) -> Result<(), BridgeError> {
    let at = openable(&library, &path, member.as_deref(), &opened_dir())?;
    log::info!("opening {}", at.display());
    desktop::open(&at).map_err(|error| BridgeError::Unreadable(format!("{path}: {error}")))
}

/// Show something in the system's file manager.
#[tauri::command]
pub async fn file_reveal(library: tauri::State<'_, Library>, path: String) -> Result<(), BridgeError> {
    let at = if path.is_empty() { library.root().to_path_buf() } else { entry(&library, &path)?.absolute };
    desktop::reveal(&at).map_err(|error| BridgeError::Unreadable(format!("{path}: {error}")))
}

/// Give a file or folder another name.
#[tauri::command]
pub async fn file_rename(
    library: tauri::State<'_, Library>,
    path: String,
    name: String,
) -> Result<String, BridgeError> {
    file_rename_in(&library, &path, &name)
}

/// Put files and folders into another folder.
#[tauri::command]
pub async fn file_move(
    library: tauri::State<'_, Library>,
    paths: Vec<String>,
    into: String,
) -> Result<Vec<String>, BridgeError> {
    file_move_in(&library, &paths, &into)
}

/// Make an empty folder.
#[tauri::command]
pub async fn folder_create(
    library: tauri::State<'_, Library>,
    under: String,
    name: String,
) -> Result<String, BridgeError> {
    folder_create_in(&library, &under, &name)
}

/// Bring files and folders in from outside.
#[tauri::command]
pub async fn file_bring(
    library: tauri::State<'_, Library>,
    from: Vec<String>,
    into: String,
    take: Take,
) -> Result<Vec<String>, BridgeError> {
    file_bring_in(&library, &from, &into, take)
}

/// Send files and folders to the recycle bin.
#[tauri::command]
pub async fn file_recycle(
    library: tauri::State<'_, Library>,
    paths: Vec<String>,
    forget: bool,
) -> Result<RecycleView, BridgeError> {
    file_recycle_in(&library, &paths, forget)
}

/// Find files the library holds twice.
#[tauri::command]
pub async fn file_duplicates(
    library: tauri::State<'_, Library>,
    smallest: u64,
) -> Result<DuplicatesView, BridgeError> {
    Ok(file_duplicates_in(&library, smallest))
}
