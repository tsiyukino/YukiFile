//! What a Unity project has in it, by Unity's own names for things.
//!
//! Unity gives every asset a GUID and writes it in a small file beside the
//! asset. A package carries the same GUIDs, and importing it keeps them, so
//! whether a package was imported is a question with an exact answer: are its
//! GUIDs in the project. A person can rename and move what they imported as
//! much as they like, and the answer does not change.
//!
//! Nothing here writes to a project, and nothing here knows what one is for.

use std::collections::HashSet;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// The file Unity keeps an asset's GUID in: the asset's name and this.
const BESIDE: &str = ".meta";
/// How much of one is read. The GUID is on its second line.
const HEAD: u64 = 256;
/// Where a project keeps assets. The rest of it is Unity's own cache.
const HOLDS_ASSETS: [&str; 2] = ["Assets", "Packages"];
/// Reading a hundred thousand small files is mostly waiting for the disk.
const READERS: usize = 8;

/// A project, as its own files describe it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Project {
    pub root: PathBuf,
    /// The editor version it was last opened with, as Unity writes it.
    pub version: Option<String>,
    /// When it was last worked in, as far as its files tell.
    pub touched: Option<SystemTime>,
}

/// The project in this folder, if it is one: it has assets, and it says which
/// editor it belongs to.
pub fn at(root: &Path) -> Option<Project> {
    let settings = root.join("ProjectSettings");
    let version = fs::read_to_string(settings.join("ProjectVersion.txt")).ok()?;
    if !root.join("Assets").is_dir() {
        return None;
    }
    Some(Project {
        root: root.to_path_buf(),
        version: version
            .lines()
            .find_map(|line| line.strip_prefix("m_EditorVersion:"))
            .map(|version| version.trim().to_string()),
        touched: newest([root.join("Library"), root.join("Assets"), settings]),
    })
}

/// Every project in a folder: the folder itself, or what lies directly in it
/// or one folder further down.
pub fn within(folder: &Path) -> Vec<Project> {
    fn look(folder: &Path, further: u32, found: &mut Vec<Project>) {
        if let Some(project) = at(folder) {
            found.push(project);
        } else if further > 0 {
            for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
                if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                    look(&entry.path(), further - 1, found);
                }
            }
        }
    }
    let mut found = Vec::new();
    look(folder, 2, &mut found);
    found
}

/// The projects Unity Hub lists, from the text of its list.
///
/// Its format is Unity's to change, so whatever does not read is passed over.
pub fn listed_by_hub(text: &str) -> Vec<PathBuf> {
    let Ok(held) = serde_json::from_str::<serde_json::Value>(text) else { return Vec::new() };
    let Some(projects) = held.get("data").and_then(|data| data.as_object()) else { return Vec::new() };
    projects
        .iter()
        .map(|(key, project)| PathBuf::from(project.get("path").and_then(|path| path.as_str()).unwrap_or(key)))
        .collect()
}

/// Something that differs once a project took something in, without reading it.
///
/// Unity rewrites its own database of assets whenever it imports. A project
/// never opened has none, and then its folders have to do.
pub fn stamp(root: &Path) -> Option<SystemTime> {
    newest(
        [root.join("Library/SourceAssetDB"), root.join("Library/ArtifactDB"), root.join("Assets"), root.join("Packages")],
    )
}

fn newest(paths: impl IntoIterator<Item = PathBuf>) -> Option<SystemTime> {
    paths.into_iter().filter_map(|path| fs::metadata(path).ok()?.modified().ok()).max()
}

/// A GUID as Unity writes it: 32 hexadecimal digits. Held as a number, since
/// a project has a hundred thousand of them.
pub fn guid(text: &str) -> Option<u128> {
    (text.len() == 32).then(|| u128::from_str_radix(text, 16).ok()).flatten()
}

/// The GUID of everything in a project.
pub fn guids(root: &Path) -> HashSet<u128> {
    let mut beside = Vec::new();
    for folder in HOLDS_ASSETS {
        gather(&root.join(folder), &mut beside);
    }
    let share = beside.len().div_ceil(READERS).max(1);
    std::thread::scope(|scope| {
        let readers: Vec<_> = beside
            .chunks(share)
            .map(|paths| scope.spawn(move || paths.iter().filter_map(|path| written_in(path).ok()?).collect::<Vec<_>>()))
            .collect();
        readers.into_iter().flat_map(|reader| reader.join().unwrap_or_default()).collect()
    })
}

fn gather(folder: &Path, into: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        // Not followed: a link in a project often leads to another project.
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            gather(&entry.path(), into);
        } else if entry.file_name().to_string_lossy().ends_with(BESIDE) {
            into.push(entry.path());
        }
    }
}

fn written_in(beside: &Path) -> io::Result<Option<u128>> {
    let mut head = Vec::new();
    fs::File::open(beside)?.take(HEAD).read_to_end(&mut head)?;
    let head = String::from_utf8_lossy(&head);
    Ok(head.lines().find_map(|line| line.strip_prefix("guid:")).and_then(|text| guid(text.trim())))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("yukifile-unity-{}-{name}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn file(&self, path: &str, text: &str) -> &Self {
            let at = self.0.join(path);
            fs::create_dir_all(at.parent().unwrap()).unwrap();
            fs::write(at, text).unwrap();
            self
        }

        fn project(&self, name: &str) -> &Self {
            self.file(&format!("{name}/ProjectSettings/ProjectVersion.txt"), "m_EditorVersion: 2022.3.22f1\nm_EditorVersionWithRevision: x\n")
                .file(&format!("{name}/Assets/hat.png"), "")
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn projects_are_found_a_folder_or_two_down_and_not_inside_one_another() {
        let folder = Folder::new("found");
        folder.project("Kohaku").project("old/Lumi").project("Kohaku/Assets/sample").file("notes/readme.txt", "");
        let mut names: Vec<String> =
            within(&folder.0).iter().map(|p| p.root.strip_prefix(&folder.0).unwrap().to_string_lossy().replace('\\', "/")).collect();
        names.sort();
        assert_eq!(names, ["Kohaku", "old/Lumi"]);
        assert_eq!(at(&folder.0.join("Kohaku")).unwrap().version.as_deref(), Some("2022.3.22f1"));
        assert_eq!(at(&folder.0.join("notes")), None);
    }

    #[test]
    fn every_asset_answers_to_its_guid_wherever_it_was_moved() {
        let folder = Folder::new("guids");
        folder
            .project("p")
            .file("p/Assets/hat.png.meta", "fileFormatVersion: 2\nguid: 0123456789abcdef0123456789abcdef\nTextureImporter:\n")
            .file("p/Packages/shader/lit.meta", "fileFormatVersion: 2\r\nguid: ffffffffffffffffffffffffffffffff\r\n")
            .file("p/Assets/broken.meta", "guid: nothing like one")
            .file("p/Library/other.meta", "guid: 11111111111111111111111111111111");
        let found = guids(&folder.0.join("p"));
        assert_eq!(found, HashSet::from([0x0123456789abcdef0123456789abcdef, u128::MAX]));
    }

    #[test]
    fn the_hubs_list_is_read_and_a_later_shape_of_it_is_not_a_failure() {
        let listed = listed_by_hub(
            r#"{"schema_version":"v1","data":{"D:\\u\\Lumi":{"title":"Lumi","path":"D:\\u\\Lumi","version":"2022.3.22f1"},"/home/p":{}}}"#,
        );
        assert_eq!(listed, [PathBuf::from("/home/p"), PathBuf::from("D:\\u\\Lumi")]);
        for later in ["", "[]", r#"{"data":[1,2]}"#, r#"{"schema_version":"v9"}"#] {
            assert_eq!(listed_by_hub(later), Vec::<PathBuf>::new());
        }
    }
}
