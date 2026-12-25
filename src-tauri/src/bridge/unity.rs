//! Unity packages in the library, and the projects they went into.
//!
//! # What a package holds is remembered
//!
//! A package is one compressed stream, so listing it means reading all of it,
//! and a library holds hundreds. What was read is kept beside the database in
//! `.yukifile/cache`, by the size and date of the file it was read from. It
//! can be deleted at any time and costs only the reading again.
//!
//! # A project is outside the library, and a plugin still sees little of it
//!
//! Everything else a plugin reads is inside the library root. Projects are
//! not, so this says of them only what the question needs: a name, a version,
//! and how much of a package is there. Where a project lies is not said. And
//! only two places are looked in -- the list Unity Hub keeps, and folders a
//! person named in a setting the plugin declared to be a folder. No plugin
//! can write a setting, so none can choose where to look.

use std::collections::{BTreeMap, HashSet};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;

use tauri::Manager;

use crate::bridge::{BridgeError, Library};
use crate::commands::unitypackage::{self, Asset, Package};
use crate::commands::unityproject::{self, Project};
use crate::plugin::manifest::SettingKind;
use crate::plugin::registry::Registry;
use crate::scan::walk::LIBRARY_DIR;
use crate::store::settings;

/// Where listings are kept. Named after the shape they are written in, so
/// that another shape starts over instead of misreading these.
const LISTINGS: &str = "cache/packages-1";

/// And where what a project holds is.
const CONTENTS: &str = "cache/projects-1";

/// What a package holds, from memory when it was read before.
pub fn package_in(library: &Library, path: &str, member: Option<&str>) -> Result<Package, BridgeError> {
    let resolved = library.resolve(path)?;
    let member = member.filter(|member| !member.is_empty());
    let kept = kept_at(library, &resolved, member);
    if let Some(package) = kept.as_deref().and_then(recall) {
        return Ok(package);
    }
    let package = match member {
        Some(member) => unitypackage::list_within(&resolved, member),
        None => unitypackage::list(&resolved),
    }
    .map_err(|error| BridgeError::from_unity(error, path))?;
    if let Some(kept) = kept {
        // Not being able to remember is no reason not to answer.
        if let Err(error) = remember(&kept, &package) {
            log::warn!("a package's listing was not kept: {error}");
        }
    }
    Ok(package)
}

/// The file a listing is kept in. Not by the path, so that moving a package
/// does not forget it; a copy with the same date and size is the same bytes.
fn kept_at(library: &Library, package: &Path, member: Option<&str>) -> Option<PathBuf> {
    let metadata = std::fs::metadata(package).ok().filter(std::fs::Metadata::is_file)?;
    let changed = metadata.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_nanos();
    let key = blake3::hash(format!("{}\n{changed}\n{}", metadata.len(), member.unwrap_or("")).as_bytes()).to_hex();
    Some(library.root().join(LIBRARY_DIR).join(LISTINGS).join(&key[..32]))
}

/// One asset a line: its GUID, its size or `-` for a folder, whether it has a
/// picture, and its path, which may hold anything but a line break.
fn remember(kept: &Path, package: &Package) -> std::io::Result<()> {
    let folder = kept.parent().unwrap_or(kept);
    std::fs::create_dir_all(folder)?;
    let writing = kept.with_extension("writing");
    let mut out = flate2::write::GzEncoder::new(std::fs::File::create(&writing)?, flate2::Compression::fast());
    for Asset { guid, path, size, has_preview } in &package.assets {
        let size = size.map_or("-".to_string(), |size| size.to_string());
        writeln!(out, "{guid}\t{size}\t{}\t{path}", u8::from(*has_preview))?;
    }
    out.finish()?;
    std::fs::rename(&writing, kept)
}

fn recall(kept: &Path) -> Option<Package> {
    let mut text = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(kept).ok()?).read_to_string(&mut text).ok()?;
    let assets = text
        .lines()
        .map(|line| {
            let mut parts = line.splitn(4, '\t');
            let guid = parts.next()?.to_string();
            let size = match parts.next()? {
                "-" => None,
                size => Some(size.parse().ok()?),
            };
            let has_preview = parts.next()? == "1";
            Some(Asset { guid, size, has_preview, path: parts.next()?.to_string() })
        })
        .collect::<Option<Vec<_>>>()?;
    Some(Package { assets })
}

/// How hard to look at a project.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Look {
    /// Say what was found last time, or nothing if nobody looked. Reads no
    /// project, so a page may ask in passing.
    Known,
    /// Read it if Unity imported anything since.
    Changed,
    /// Read it whatever it says.
    Again,
}

/// What a project was found to hold, and the sign it bore then.
#[derive(Clone)]
struct Holds {
    guids: Arc<HashSet<u128>>,
    stamp: u128,
}

/// The projects told of so far, by the key they were told of under.
#[derive(Default)]
pub struct Projects {
    at: Mutex<BTreeMap<String, PathBuf>>,
    holds: Mutex<BTreeMap<String, Holds>>,
}

impl Projects {
    /// What a project holds, read as `look` asks. Kept beside the listings of
    /// packages, since a project is a hundred thousand small files.
    fn guids(&self, library: &Library, key: &str, look: Look) -> Result<Option<Arc<HashSet<u128>>>, BridgeError> {
        let poisoned = || BridgeError::Storage("what the projects hold is in an unknown state".into());
        let root = self.at.lock().map_err(|_| poisoned())?.get(key).cloned();
        let root = root.ok_or_else(|| BridgeError::NotFound(key.to_string()))?;
        // A key out of the list above is hexadecimal and nothing else.
        let kept = library.root().join(LIBRARY_DIR).join(CONTENTS).join(key);

        let known = self.holds.lock().map_err(|_| poisoned())?.get(key).cloned().or_else(|| recall_project(&kept));
        let stamp = unityproject::stamp(&root).and_then(|at| at.duration_since(UNIX_EPOCH).ok()).map_or(0, |at| at.as_nanos());
        let held = match (known, look) {
            (known, Look::Known) => known,
            (Some(known), Look::Changed) if known.stamp == stamp => Some(known),
            // Read without the lock: another project can be asked about
            // meanwhile.
            _ => {
                let held = Holds { guids: Arc::new(unityproject::guids(&root)), stamp };
                if let Err(error) = remember_project(&kept, &held) {
                    log::warn!("what a project holds was not kept: {error}");
                }
                Some(held)
            }
        };
        if let Some(held) = &held {
            self.holds.lock().map_err(|_| poisoned())?.insert(key.to_string(), held.clone());
        }
        Ok(held.map(|held| held.guids))
    }
}

/// The sign it bore, then every GUID, sixteen bytes each.
fn remember_project(kept: &Path, held: &Holds) -> std::io::Result<()> {
    std::fs::create_dir_all(kept.parent().unwrap_or(kept))?;
    let bytes: Vec<u8> = std::iter::once(&held.stamp).chain(held.guids.iter()).flat_map(|number| number.to_le_bytes()).collect();
    let writing = kept.with_extension("writing");
    std::fs::write(&writing, bytes)?;
    std::fs::rename(&writing, kept)
}

fn recall_project(kept: &Path) -> Option<Holds> {
    let bytes = std::fs::read(kept).ok().filter(|bytes| bytes.len() % 16 == 0)?;
    let mut numbers = bytes.chunks_exact(16).filter_map(|chunk| Some(u128::from_le_bytes(chunk.try_into().ok()?)));
    let stamp = numbers.next()?;
    Some(Holds { stamp, guids: Arc::new(numbers.collect()) })
}

/// A project, as a plugin may know it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ProjectView {
    /// What to ask about it by.
    pub key: String,
    /// Its folder's name, which is what Unity calls it.
    pub name: String,
    pub version: Option<String>,
    /// When it was last worked in, in milliseconds since 1970.
    pub at: Option<i64>,
}

/// The Unity projects of whoever is asking, the one last worked in first.
///
/// `hub` is where Unity Hub keeps its list. `setting` names the setting that
/// holds another folder to look in, and has to be one a plugin declared.
pub fn unity_projects_in(
    library: &Library,
    registry: &Registry,
    projects: &Projects,
    hub: Option<&Path>,
    setting: Option<&str>,
) -> Result<Vec<ProjectView>, BridgeError> {
    let mut found: Vec<Project> = hub
        .and_then(|list| std::fs::read_to_string(list).ok())
        .map(|text| unityproject::listed_by_hub(&text))
        .unwrap_or_default()
        .iter()
        .filter_map(|root| unityproject::at(root))
        .collect();
    if let Some(setting) = setting {
        if !is_folder_setting(registry, setting) {
            return Err(BridgeError::BadRequest(format!("{setting:?} is not a setting that names a folder")));
        }
        let named = library.with_connection(|connection| Ok(settings::get(connection, setting)?))?;
        found.extend(named.into_iter().flat_map(|folder| unityproject::within(Path::new(&folder))));
    }

    // Listed by the Hub and lying in the named folder is one project.
    let mut told = BTreeMap::new();
    for project in found {
        let root = project.root.canonicalize().unwrap_or(project.root);
        let key = blake3::hash(root.to_string_lossy().as_bytes()).to_hex()[..16].to_string();
        let view = ProjectView {
            key: key.clone(),
            name: root.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default(),
            version: project.version,
            at: project.touched.and_then(|at| at.duration_since(UNIX_EPOCH).ok()).map(|since| since.as_millis() as i64),
        };
        told.insert(key, (root, view));
    }
    let mut views: Vec<ProjectView> = told.values().map(|(_, view)| view.clone()).collect();
    views.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.name.cmp(&b.name)));
    if let Ok(mut at) = projects.at.lock() {
        at.extend(told.into_iter().map(|(key, (root, _))| (key, root)));
    }
    Ok(views)
}

/// Whether some running plugin declared this setting to be a folder.
fn is_folder_setting(registry: &Registry, setting: &str) -> bool {
    registry.plugins().iter().any(|plugin| {
        plugin
            .contributes
            .settings
            .iter()
            .any(|declared| declared.kind == SettingKind::Folder && setting == format!("{}/{}", plugin.id, declared.key))
    })
}

/// A package to ask about: a file, or an archive's member.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct PackageAt {
    pub path: String,
    pub member: Option<String>,
}

/// How much of a package a project has.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct ImportedView {
    pub present: usize,
    /// The package's files. Folders are not counted: importing two packages
    /// of one shop shares the shop's folder and nothing in it.
    pub total: usize,
}

/// How much of each package a project has: nothing for one that cannot be
/// read, and nothing at all when only what is known was asked for and nobody
/// looked at the project before.
pub fn unity_imported_in(
    library: &Library,
    projects: &Projects,
    project: &str,
    packages: &[PackageAt],
    look: Look,
) -> Result<Option<Vec<Option<ImportedView>>>, BridgeError> {
    let Some(here) = projects.guids(library, project, look)? else { return Ok(None) };
    let answers = packages
        .iter()
        .map(|at| {
            let package = package_in(library, &at.path, at.member.as_deref()).ok()?;
            let files: Vec<u128> = package.files().filter_map(|asset| unityproject::guid(&asset.guid)).collect();
            Some(ImportedView { present: files.iter().filter(|guid| here.contains(guid)).count(), total: files.len() })
        })
        .collect();
    Ok(Some(answers))
}

/// List the Unity projects on this computer.
#[tauri::command]
pub async fn unity_projects<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    library: tauri::State<'_, Library>,
    registry: tauri::State<'_, Registry>,
    projects: tauri::State<'_, Projects>,
    setting: Option<String>,
) -> Result<Vec<ProjectView>, BridgeError> {
    let hub = app.path().config_dir().ok().map(|config| config.join("UnityHub").join("projects-v1.json"));
    unity_projects_in(&library, &registry, &projects, hub.as_deref(), setting.as_deref())
}

/// How much of each package a project has.
#[tauri::command]
pub async fn unity_imported(
    library: tauri::State<'_, Library>,
    projects: tauri::State<'_, Projects>,
    project: String,
    packages: Vec<PackageAt>,
    look: Look,
) -> Result<Option<Vec<Option<ImportedView>>>, BridgeError> {
    unity_imported_in(&library, &projects, &project, &packages, look)
}
