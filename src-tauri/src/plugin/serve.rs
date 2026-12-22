//! Handing an installed plugin's files to the page.
//!
//! The page cannot import a module from the disk, so installed plugins are
//! served over a scheme of their own: `/<directory>/<file>`, from the plugins
//! folder and nowhere else. A manifest names its modules without an extension
//! and so may a module importing its neighbour, which is why a request with no
//! file behind it is tried again as one.

use std::fs;
use std::path::{Component, Path, PathBuf};

/// The scheme installed plugins are served under.
pub const SCHEME: &str = "yukiplugin";

/// The module that stands for the application.
const SDK: (&str, &str) = ("@yukifile/sdk.js", include_str!("sdk.js"));

/// Extensions tried, in order, for a specifier that names no file.
const MODULES: &[&str] = &["js", "mjs"];

/// A file and what to call it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Served {
    pub bytes: Vec<u8>,
    pub content_type: &'static str,
}

/// The file behind a request path, if there is one to give.
pub fn file(plugins: &Path, request: &str) -> Option<Served> {
    let path = decoded(request.trim_start_matches('/'))?;
    if path == SDK.0 {
        return Some(Served { bytes: SDK.1.as_bytes().to_vec(), content_type: content_type("js") });
    }

    // Names only: no `..`, no drive, no root. Checked before the disk is
    // asked, and the answer checked again after, for a link inside a plugin.
    if !Path::new(&path).components().all(|part| matches!(part, Component::Normal(_))) {
        return None;
    }
    let found = existing(&plugins.join(&path))?.canonicalize().ok()?;
    if !found.starts_with(plugins.canonicalize().ok()?) {
        return None;
    }
    let extension = found.extension().and_then(|e| e.to_str()).unwrap_or_default().to_lowercase();
    Some(Served { bytes: fs::read(&found).ok()?, content_type: content_type(&extension) })
}

fn existing(path: &Path) -> Option<PathBuf> {
    if path.is_file() {
        return Some(path.to_path_buf());
    }
    MODULES
        .iter()
        .map(|extension| {
            let mut name = path.as_os_str().to_owned();
            name.push(".");
            name.push(extension);
            PathBuf::from(name)
        })
        .find(|candidate| candidate.is_file())
}

/// Only what the page refuses to use when it is called something else. A
/// picture is recognised by its bytes.
fn content_type(extension: &str) -> &'static str {
    match extension {
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "json" => "application/json",
        "wasm" => "application/wasm",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

fn decoded(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%' {
            let pair = text.get(at + 1..at + 3)?;
            out.push(u8::from_str_radix(pair, 16).ok()?);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Dir(PathBuf);

    impl Dir {
        fn new(tag: &str) -> Self {
            let base = std::env::temp_dir().join(format!("yukifile-serve-{tag}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&base);
            fs::create_dir_all(base.join("plugins/a.b/lib")).expect("mkdir");
            fs::write(base.join("secret.js"), "secret").expect("write");
            fs::write(base.join("plugins/a.b/panel.js"), "panel").expect("write");
            fs::write(base.join("plugins/a.b/lib/my util.mjs"), "util").expect("write");
            fs::write(base.join("plugins/a.b/style.css"), "css").expect("write");
            Self(base)
        }
        fn ask(&self, request: &str) -> Option<(String, &'static str)> {
            file(&self.0.join("plugins"), request)
                .map(|served| (String::from_utf8(served.bytes).expect("text"), served.content_type))
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_module_is_found_with_or_without_its_extension() {
        let dir = Dir::new("found");
        let panel = Some(("panel".to_string(), "text/javascript"));
        assert_eq!(dir.ask("/a.b/panel"), panel);
        assert_eq!(dir.ask("/a.b/panel.js"), panel);
        assert_eq!(dir.ask("/a.b/lib/my%20util"), Some(("util".into(), "text/javascript")));
        assert_eq!(dir.ask("/a.b/style.css"), Some(("css".into(), "text/css")));
        assert_eq!(dir.ask("/a.b/none"), None);
        assert_eq!(dir.ask("/a.b"), None);
    }

    #[test]
    fn nothing_outside_the_plugins_folder_is_served() {
        let dir = Dir::new("confined");
        for request in ["/../secret.js", "/a.b/../../secret.js", "/%2e%2e/secret.js", "/..%5Csecret.js", "/C:/Windows/win.ini", "/%zz", ""] {
            assert_eq!(dir.ask(request), None, "{request:?}");
        }
    }

    #[test]
    fn the_sdk_answers_whatever_is_installed() {
        let nowhere = Path::new("nowhere");
        let sdk = file(nowhere, "/@yukifile/sdk.js").expect("sdk");
        assert_eq!(sdk.content_type, "text/javascript");
        assert!(String::from_utf8(sdk.bytes).expect("text").contains("globalThis.yukifile"));
    }
}
