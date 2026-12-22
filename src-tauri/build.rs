//! Tauri's own build step, and the manifests of the plugins that ship with
//! the application.
//!
//! A built-in plugin's modules are compiled into the page by the bundler. Its
//! manifest is compiled in here, so the two halves cannot come from different
//! versions and an installed copy has no folder that has to be found beside
//! it. The folder is listed rather than named: the core still knows no plugin.

use std::path::Path;
use std::{env, fs};

fn main() {
    built_in_manifests().expect("cannot read the built-in plugins");
    tauri_build::build();
}

fn built_in_manifests() -> std::io::Result<()> {
    let plugins = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("plugins");
    println!("cargo:rerun-if-changed={}", plugins.display());

    let mut found: Vec<(String, String)> = Vec::new();
    for entry in fs::read_dir(&plugins)? {
        let entry = entry?;
        let manifest = entry.path().join("manifest.json");
        if manifest.is_file() {
            println!("cargo:rerun-if-changed={}", manifest.display());
            let name = entry.file_name().to_string_lossy().into_owned();
            found.push((name, fs::read_to_string(&manifest)?));
        }
    }
    found.sort();

    let out = Path::new(&env::var("OUT_DIR").expect("cargo sets OUT_DIR")).join("built_in.rs");
    fs::write(out, format!("&{found:?}"))
}
