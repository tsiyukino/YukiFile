//! A person changing the files themselves.
//!
//! The other half of `objects`: that module edits what the library says about
//! a thing, this one moves the thing. Every operation here does both, because
//! a rename that the library learns about at the next rescan is a rename that
//! loses the object if the rescan guesses wrong.
//!
//! The disk goes first and the table second. If the table then refuses, the
//! next rescan sees a move it can work out; the other order would leave the
//! library certain of a file that is not there.

use std::path::{Path, PathBuf};

use crate::bridge::{BridgeError, Library};
use crate::commands::archive;
use crate::files::duplicates::{self, Group};
use crate::files::transfer::{self, Take};
use crate::files::{desktop, names, FileError};
use crate::scan::walk::{self, LIBRARY_DIR};
use crate::store::{edges, filing, paths, schema, values};

/// Where a copy from outside is put together before it is moved into place.
const INCOMING: &str = "incoming";

/// A place on the disk, spelled both ways.
struct Spot {
    /// Library-relative.
    path: String,
    absolute: PathBuf,
}

/// The entry at a path, without following it if it is a link.
///
/// `Library::resolve` answers "where does this lead", which is right for
/// reading and wrong here: recycling a link must not recycle what it points
/// at. So the folder is resolved and the last name is left as written.
fn entry(library: &Library, path: &str) -> Result<Spot, BridgeError> {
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
fn folder(library: &Library, path: &str) -> Result<Spot, BridgeError> {
    not_ours(path)?;
    let absolute = if path.is_empty() { library.root().to_path_buf() } else { library.resolve(path)? };
    if !absolute.is_dir() {
        return Err(BridgeError::BadRequest(format!("{path:?} is not a folder")));
    }
    Ok(Spot { path: path.to_string(), absolute })
}

/// Refuse the library's own data. Compared folded: Windows opens
/// `.YUKIFILE` as happily as `.yukifile`.
fn not_ours(path: &str) -> Result<(), BridgeError> {
    if path.split(['/', '\\']).any(|part| part.eq_ignore_ascii_case(LIBRARY_DIR)) {
        return Err(BridgeError::OutsideLibrary(path.to_string()));
    }
    Ok(())
}

fn child(parent: &str, name: &str) -> String {
    if parent.is_empty() { name.to_string() } else { format!("{parent}/{name}") }
}

fn relocated(library: &Library, from: &Spot, to_folder: &Spot, name: &str) -> Result<String, BridgeError> {
    let path = child(&to_folder.path, name);
    transfer::relocate(&from.absolute, &to_folder.absolute.join(name))?;
    library.with_connection_mut(|connection| {
        schema::in_transaction(connection, |transaction| {
            paths::move_tree(transaction, &from.path, &path)?;
            filing::refile(transaction, &from.path, &path)?;
            Ok(())
        })
    })?;
    Ok(path)
}

/// Give a file or folder another name, where it is. Returns its new path.
pub fn file_rename_in(library: &Library, path: &str, name: &str) -> Result<String, BridgeError> {
    let from = entry(library, path)?;
    names::check(name)?;
    let parent = path.rsplit_once('/').map_or("", |(parent, _)| parent);
    relocated(library, &from, &folder(library, parent)?, name)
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
    spots.iter().map(|spot| relocated(library, spot, &target, last(&spot.path))).collect()
}

fn last(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// Make an empty folder. Returns its path.
pub fn folder_create_in(library: &Library, under: &str, name: &str) -> Result<String, BridgeError> {
    let parent = folder(library, under)?;
    names::check(name)?;
    std::fs::create_dir(parent.absolute.join(name)).map_err(|error| match error.kind() {
        std::io::ErrorKind::AlreadyExists => BridgeError::from(FileError::Exists(name.to_string())),
        _ => BridgeError::from(FileError::from(error)),
    })?;
    Ok(child(under, name))
}

/// Bring files and folders from outside into the library.
pub fn file_bring_in(
    library: &Library,
    from: &[String],
    into: &str,
    take: Take,
    discard: impl Fn(&Path) -> std::io::Result<()>,
) -> Result<Vec<String>, BridgeError> {
    let target = folder(library, into)?;
    let staging = library.root().join(LIBRARY_DIR).join(INCOMING);
    from.iter()
        .map(|source| {
            let source = Path::new(source)
                .canonicalize()
                .map_err(|error| BridgeError::from_io(error, source))?;
            if source.starts_with(library.root()) {
                return Err(BridgeError::BadRequest(
                    "that is already in the library; move it instead".to_string(),
                ));
            }
            let name = transfer::bring_in(&source, &target.absolute, &staging, take, &discard)?;
            Ok(child(into, &name))
        })
        .collect()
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
pub fn file_recycle_in(
    library: &Library,
    recycling: &[String],
    forget: bool,
    bin: impl Fn(&Path) -> std::io::Result<()>,
) -> Result<RecycleView, BridgeError> {
    let spots = recycling.iter().map(|path| entry(library, path)).collect::<Result<Vec<_>, _>>()?;
    let mut view = RecycleView { recycled: 0, forgotten: 0 };
    for spot in spots {
        // Already gone with a folder above it that was in the same list.
        if spot.absolute.symlink_metadata().is_err() {
            continue;
        }
        bin(&spot.absolute).map_err(FileError::from)?;
        view.recycled += 1;
        view.forgotten += library.with_connection_mut(|connection| {
            schema::in_transaction(connection, |transaction| forget_places(transaction, &spot.path, forget))
        })?;
    }
    Ok(view)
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

    let name = last(member);
    names::check(name)?;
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
    file_bring_in(&library, &from, &into, take, desktop::recycle)
}

/// Send files and folders to the recycle bin.
#[tauri::command]
pub async fn file_recycle(
    library: tauri::State<'_, Library>,
    paths: Vec<String>,
    forget: bool,
) -> Result<RecycleView, BridgeError> {
    file_recycle_in(&library, &paths, forget, desktop::recycle)
}

/// Find files the library holds twice.
#[tauri::command]
pub async fn file_duplicates(
    library: tauri::State<'_, Library>,
    smallest: u64,
) -> Result<DuplicatesView, BridgeError> {
    Ok(file_duplicates_in(&library, smallest))
}
