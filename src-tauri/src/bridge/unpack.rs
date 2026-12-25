//! Unpacking archives where they lie, and finding the ones already unpacked.
//!
//! An archive and the folder it unpacks to are one thing in two places, so the
//! folder is written down as one more location of the same object: whatever
//! was known about the archive is known about what came out of it.

use std::io::Read;
use std::path::{Path, PathBuf};

use crate::bridge::files::{child, counted, entry, last, INCOMING};
use crate::bridge::objects::taken_or_storage;
use crate::bridge::{BridgeError, Library};
use crate::commands::archive::{self, Listing};
use crate::files::steps::Step;
use crate::files::transfer::Stage;
use crate::files::{names, FileError};
use crate::scan::walk::{Kind, LIBRARY_DIR};
use crate::store::paths;

/// What unpacking did.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
pub struct UnpackView {
    /// The folders that came out, in the order asked for.
    pub folders: Vec<String>,
    /// What could not be unpacked, and why.
    pub failed: Vec<(String, BridgeError)>,
}

/// Unpack archives beside themselves, and with `discard` recycle them after.
///
/// Whatever one holds ends up in one folder: the archive's own, when it holds
/// a single folder and nothing else, or a new one with the archive's name. The
/// unpacking is done aside and before the deed, like bringing files in, so the
/// library answers meanwhile and half an archive is never seen in it. One that
/// cannot be unpacked does not stop the others.
pub fn archive_unpack_in(library: &Library, archives: &[String], discard: bool) -> Result<UnpackView, BridgeError> {
    let mut view = UnpackView::default();
    let mut out: Vec<(String, String)> = Vec::new();
    for path in archives {
        match unpack_one(library, path) {
            Ok(folder) => out.push((path.clone(), folder)),
            Err(error) => view.failed.push((path.clone(), error)),
        }
    }
    view.folders = out.iter().map(|(_, folder)| folder.clone()).collect();

    library.act("archive.unpack", |transaction, note| {
        counted(note, &out.iter().map(|(path, _)| path.clone()).collect::<Vec<_>>());
        for (_, folder) in &out {
            note.did(Step::Arrived { path: folder.clone() });
        }
        if discard {
            note.perform_all(out.iter().map(|(path, _)| Step::Left { path: path.clone() }).collect())?;
        }
        for (path, folder) in &out {
            if let Some(object) = paths::object_at(transaction, path)? {
                paths::record(transaction, object, folder, Kind::Folder, None, None, None)
                    .map_err(|error| taken_or_storage(error, folder))?;
                if discard {
                    paths::forget(transaction, path)?;
                }
            }
        }
        Ok(())
    })?;
    Ok(view)
}

/// Unpack one archive beside itself. Returns the folder.
fn unpack_one(library: &Library, path: &str) -> Result<String, BridgeError> {
    let at = entry(library, path)?;
    let parent = path.rsplit_once('/').map_or("", |(parent, _)| parent);
    let beside = at.absolute.parent().map(Path::to_path_buf).unwrap_or_default();

    let stage = Stage::new(&library.root().join(LIBRARY_DIR).join(INCOMING)).map_err(FileError::from)?;
    // A folder of its own in the stage, so that the stage can be renamed out
    // of and still clean up after itself.
    let held = stage.0.join("unpacked");
    std::fs::create_dir(&held).map_err(FileError::from)?;
    archive::extract_all(&at.absolute, &held, None).map_err(|error| BridgeError::from_archive(error, path))?;

    let (whole, name) = match only_folder(&held) {
        Some(inner) => {
            let name = inner.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
            (inner, name)
        }
        None => (held, stem(last(path)).to_string()),
    };
    let name = names::free_in(&beside, &names::nearest(&name));
    std::fs::rename(&whole, beside.join(&name)).map_err(FileError::from)?;
    Ok(child(parent, &name))
}

/// The one folder a folder holds, when it holds nothing else.
fn only_folder(held: &Path) -> Option<PathBuf> {
    let mut entries = std::fs::read_dir(held).ok()?;
    let first = entries.next()?.ok()?.path();
    (entries.next().is_none() && first.is_dir()).then_some(first)
}

fn stem(name: &str) -> &str {
    match name.rsplit_once('.') {
        Some((stem, _)) if !stem.is_empty() => stem,
        _ => name,
    }
}

/// An archive that lies unpacked beside itself.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct UnpackedView {
    pub archive: String,
    pub folder: String,
    /// What the archive weighs, which is what recycling it frees.
    pub size: u64,
    /// The objects at each, when the library knows them.
    pub archive_object: Option<String>,
    pub folder_object: Option<String>,
}

/// Which of these archives have everything in them unpacked next to them.
///
/// Looked for in the folder with the archive's name, the folder it would
/// unpack to, and any other place of the same object. Every byte is compared,
/// by the checksums the archive keeps: this is said to somebody deciding what
/// to throw away, and a file edited since is a reason to keep the original.
pub fn archive_unpacked_in(library: &Library, archives: &[String]) -> Result<Vec<UnpackedView>, BridgeError> {
    let mut found = Vec::new();
    for path in archives {
        let Ok(at) = entry(library, path) else { continue };
        let Ok(listing) = archive::list(&at.absolute) else { continue };
        let top = top_folder(&listing);
        let parent = path.rsplit_once('/').map_or("", |(parent, _)| parent);

        let (object, others) = library.with_connection(|connection| {
            let object = paths::object_at(connection, path)?;
            Ok((object, object.map_or(Ok(Vec::new()), |id| paths::of_object(connection, id))?))
        })?;
        let mut candidates = vec![child(parent, stem(last(path)))];
        candidates.extend(top.iter().map(|top| child(parent, top)));
        candidates.extend(others);
        candidates.dedup();

        let folder = candidates.into_iter().find(|candidate| {
            candidate != path
                && library.resolve(candidate).is_ok_and(|folder| folder.is_dir() && holds_all(&folder, &listing, top.as_deref()))
        });
        if let Some(folder) = folder {
            // The disk may answer to another spelling than its own; the entry
            // of the folder is only found by the right one.
            let (above, name) = folder.rsplit_once('/').unwrap_or(("", &folder));
            let folder = child(above, &names::as_spelled(&library.root().join(above), name));
            let folder_object = library.with_connection(|connection| Ok(paths::object_at(connection, &folder)?))?;
            found.push(UnpackedView {
                archive: path.clone(),
                folder,
                size: at.absolute.metadata().map(|data| data.len()).unwrap_or(0),
                archive_object: object.map(|id| id.to_string()),
                folder_object: folder_object.map(|id| id.to_string()),
            });
        }
    }
    Ok(found)
}

/// The folder everything in an archive is in, if there is one.
fn top_folder(listing: &Listing) -> Option<String> {
    let mut tops = listing.files().filter(|member| !archive::is_clutter(&member.path)).map(|member| member.path.split_once('/'));
    let (top, _) = tops.next()??;
    tops.all(|other| other.is_some_and(|(other, _)| other == top)).then(|| top.to_string())
}

/// Whether a folder has every file of an archive, unchanged. `top` is the
/// folder the archive keeps them all in, which may be this one.
fn holds_all(folder: &Path, listing: &Listing, top: Option<&str>) -> bool {
    let files: Vec<_> = listing.files().filter(|member| !archive::is_clutter(&member.path)).collect();
    let under = |without: Option<&str>| -> Option<Vec<PathBuf>> {
        files
            .iter()
            .map(|member| {
                let inner = match without {
                    Some(top) => member.path.strip_prefix(top)?.trim_start_matches('/'),
                    None => &member.path,
                };
                let parts: Vec<String> = inner.split('/').map(names::nearest).collect();
                let at = folder.join(parts.join("/"));
                at.metadata().is_ok_and(|data| data.is_file() && data.len() == member.size).then_some(at)
            })
            .collect()
    };
    // Sizes first, for they cost nothing and settle most.
    let Some(places) = under(None).or_else(|| top.and_then(|top| under(Some(top)))) else { return false };
    !files.is_empty() && files.iter().zip(places).all(|(member, at)| checksum(&at).is_ok_and(|sum| sum == member.crc))
}

fn checksum(path: &Path) -> std::io::Result<u32> {
    let mut file = std::fs::File::open(path)?;
    let mut sum = flate2::Crc::new();
    let mut buffer = vec![0; 256 * 1024];
    loop {
        match file.read(&mut buffer)? {
            0 => return Ok(sum.sum()),
            n => sum.update(&buffer[..n]),
        }
    }
}

/// Unpack archives beside themselves.
#[tauri::command]
pub async fn archive_unpack(
    library: tauri::State<'_, Library>,
    paths: Vec<String>,
    discard: bool,
) -> Result<UnpackView, BridgeError> {
    archive_unpack_in(&library, &paths, discard)
}

/// Which archives already lie unpacked.
#[tauri::command]
pub async fn archive_unpacked(
    library: tauri::State<'_, Library>,
    paths: Vec<String>,
) -> Result<Vec<UnpackedView>, BridgeError> {
    archive_unpacked_in(&library, &paths)
}
