//! A person adding plugins and taking them away.
//!
//! What a library runs is `settings`; what a machine has is here. Both take
//! effect at the next start, because the page arbitrated its slots against the
//! set it was opened with, so the third command here is the one that restarts.

use std::path::{Path, PathBuf};

use crate::bridge::BridgeError;
use crate::files::desktop;
use crate::plugin::manifest::{Manifest, Origin};
use crate::plugin::{discover, install};

/// Where installed plugins live. Managed by the binary. `None` when the
/// system has no place for an application's own files, and then nothing can be
/// installed.
pub struct PluginsDir(pub Option<PathBuf>);

/// What did not load at startup and why, for the settings page. The log has
/// it too, and nobody whose plugin is missing thinks to open the log.
pub struct LeftOut(pub Vec<(String, String)>);

impl PluginsDir {
    fn folder(&self) -> Result<&Path, BridgeError> {
        self.0
            .as_deref()
            .ok_or_else(|| BridgeError::NotChanged("there is nowhere to keep a plugin".to_string()))
    }
}

/// Install from a folder or an archive. Returns the manifest of what arrived.
pub fn plugin_install_in(
    plugins: &Path,
    from: &str,
    discard: impl Fn(&Path) -> std::io::Result<()>,
) -> Result<Manifest, BridgeError> {
    let source = Path::new(from);
    if !source.exists() {
        return Err(BridgeError::NotFound(from.to_string()));
    }
    let taken: Vec<String> = discover::built_in().manifests.into_iter().map(|m| m.id).collect();
    let mut manifest = install::install(source, plugins, &taken, discard)
        .map_err(|error| BridgeError::NotChanged(error.to_string()))?;
    manifest.origin = Origin::Installed;
    Ok(manifest)
}

/// Take an installed plugin away.
///
/// Found by reading the folder again rather than by joining the id onto it:
/// an id is whatever a manifest said, and this throws a folder away.
pub fn plugin_remove_in(
    plugins: &Path,
    id: &str,
    discard: impl Fn(&Path) -> std::io::Result<()>,
) -> Result<(), BridgeError> {
    let held = discover::in_directory(plugins).map_err(|error| BridgeError::Storage(error.to_string()))?;
    let manifest = held
        .manifests
        .iter()
        .find(|manifest| manifest.id == id)
        .ok_or_else(|| BridgeError::NotFound(id.to_string()))?;
    discard(&plugins.join(&manifest.directory)).map_err(|error| BridgeError::NotChanged(error.to_string()))
}

/// Install a plugin the person chose in a dialog.
#[tauri::command]
pub async fn plugin_install(
    plugins: tauri::State<'_, PluginsDir>,
    from: String,
) -> Result<Manifest, BridgeError> {
    let manifest = plugin_install_in(plugins.folder()?, &from, desktop::recycle)?;
    log::info!("installed {} {}", manifest.id, manifest.version);
    Ok(manifest)
}

/// Take an installed plugin away, to the recycle bin.
#[tauri::command]
pub async fn plugin_remove(plugins: tauri::State<'_, PluginsDir>, id: String) -> Result<(), BridgeError> {
    plugin_remove_in(plugins.folder()?, &id, desktop::recycle)
}

/// Open the folder installed plugins live in, for whoever is writing one.
#[tauri::command]
pub async fn plugin_folder_open(plugins: tauri::State<'_, PluginsDir>) -> Result<(), BridgeError> {
    let folder = plugins.folder()?;
    std::fs::create_dir_all(folder)
        .and_then(|()| desktop::open(folder))
        .map_err(|error| BridgeError::NotChanged(error.to_string()))
}

/// Start again with the plugins and libraries as they now are.
#[tauri::command]
pub fn app_restart<R: tauri::Runtime>(app: tauri::AppHandle<R>) {
    app.restart()
}
