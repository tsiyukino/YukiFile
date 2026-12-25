//! Looking at what is inside a file, without unpacking it.
//!
//! `file.url` lets a viewer draw a file it cannot read
//! (`docs/decisions/2026-09-03_a-viewer-gets-a-url-not-bytes.md`). These two
//! say the same of a thing inside a file: the readme in an archive, the
//! pictures of what a package holds. The bytes go to a temporary copy, the
//! same place a file opened out of its archive goes, which startup clears.

use std::path::Path;

use tauri::{Manager, State};

use crate::bridge::commands::asset_url;
use crate::bridge::files::{openable, opened_dir};
use crate::bridge::{BridgeError, Library};
use crate::commands::{archive, unitypackage};
use crate::files::FileError;

/// The largest member copied out only to be looked at.
///
/// Opening one is a decision and has no limit; looking is what a person does
/// on the way past, and should not cost gigabytes of disk.
const LIMIT: u64 = 512 * 1024 * 1024;

/// The most pictures taken from one package. A page of them is what a person
/// looks at, and one shop's package holds thousands.
const PICTURES: usize = 240;

/// The picture Unity kept of one asset, and where to fetch it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct PictureView {
    pub guid: String,
    pub url: String,
}

/// Copy one member of an archive out, to be looked at.
pub fn archive_member_out(library: &Library, path: &str, member: &str, under: &Path) -> Result<std::path::PathBuf, BridgeError> {
    let resolved = library.resolve(path)?;
    let size = archive::size_of(&resolved, member).map_err(|error| BridgeError::from_archive(error, path))?;
    if size > LIMIT {
        return Err(BridgeError::BadRequest(format!("{member:?} is too large to look at without opening it")));
    }
    openable(library, path, Some(member), under)
}

/// Copy a package's own pictures of its assets out. Returns them by GUID.
///
/// All in one pass: a package is one compressed stream, and asking for them
/// one at a time reads it from the start each time.
pub fn unitypackage_previews_out(
    library: &Library,
    path: &str,
    member: Option<&str>,
    under: &Path,
) -> Result<Vec<(String, std::path::PathBuf)>, BridgeError> {
    let resolved = library.resolve(path)?;
    let member = member.filter(|member| !member.is_empty());
    let read = match member {
        Some(member) => unitypackage::previews_within(&resolved, member, PICTURES),
        None => unitypackage::previews(&resolved, PICTURES),
    }
    .map_err(|error| BridgeError::from_unity(error, path))?;

    let key = blake3::hash(format!("{}\n{}", resolved.display(), member.unwrap_or("")).as_bytes()).to_hex();
    let folder = under.join(&key[..16]);
    let io = |error: std::io::Error| BridgeError::from(FileError::from(error));
    std::fs::create_dir_all(&folder).map_err(io)?;
    read.into_iter()
        .map(|(guid, bytes)| {
            // Named by content: a GUID is the package's word, and what it
            // spells is not something to make a path out of.
            let target = folder.join(blake3::hash(&bytes).to_hex().as_str());
            std::fs::write(&target, &bytes).map_err(io)?;
            Ok((guid, target))
        })
        .collect()
}

fn granted<R: tauri::Runtime>(app: &tauri::AppHandle<R>, target: &Path) -> Result<String, BridgeError> {
    app.asset_protocol_scope().allow_file(target).map_err(|error| BridgeError::Unreadable(error.to_string()))?;
    Ok(asset_url(target))
}

/// A URL a viewer can render, for one member of an archive.
#[tauri::command]
pub async fn archive_member_url<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    library: State<'_, Library>,
    path: String,
    member: String,
) -> Result<String, BridgeError> {
    granted(&app, &archive_member_out(&library, &path, &member, &opened_dir())?)
}

/// The pictures a Unity package holds of its own assets.
#[tauri::command]
pub async fn unitypackage_previews<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    library: State<'_, Library>,
    path: String,
    member: Option<String>,
) -> Result<Vec<PictureView>, BridgeError> {
    unitypackage_previews_out(&library, &path, member.as_deref(), &opened_dir())?
        .into_iter()
        .map(|(guid, target)| Ok(PictureView { guid, url: granted(&app, &target)? }))
        .collect()
}
