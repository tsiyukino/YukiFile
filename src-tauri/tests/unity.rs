//! Packages in the library against the projects they were imported into.

mod common;

use std::fs;
use std::path::Path;

use common::Place;
use yukifile::bridge::settings::setting_set_in;
use yukifile::bridge::unity::*;
use yukifile::bridge::BridgeError;
use yukifile::commands::unitypackage::fixture;
use yukifile::plugin::manifest::Manifest;
use yukifile::plugin::registry::Registry;

const HAT: &str = "0123456789abcdef0123456789abcdef";
const LACE: &str = "11111111111111111111111111111111";
const FOLDER: &str = "22222222222222222222222222222222";

const SETTING: &str = "com.example.outfits/projects";

fn registry() -> Registry {
    let manifest = r#"{"id": "com.example.outfits", "contributes": {"settings": [
        {"key": "projects", "label": "Projects", "kind": "folder"},
        {"key": "depth", "label": "Depth", "kind": "number"}]}}"#;
    Registry::load(vec![Manifest::parse(manifest).expect("manifest")]).expect("registry")
}

/// A package of a hat, its lace, and the folder both lie in.
fn outfit(place: &Place, path: &str) {
    let package = fixture::package(&[
        (FOLDER, "Assets/Shop", None, false),
        (HAT, "Assets/Shop/hat.fbx", Some(b"hat"), false),
        (LACE, "Assets/Shop/lace \t odd.png", Some(b"lace"), true),
    ]);
    place.file(path, &package);
}

fn project(at: &Path, guids: &[&str]) {
    fs::create_dir_all(at.join("Assets")).expect("mkdir");
    fs::create_dir_all(at.join("ProjectSettings")).expect("mkdir");
    fs::write(at.join("ProjectSettings/ProjectVersion.txt"), "m_EditorVersion: 2022.3.22f1\n").expect("write");
    for (n, guid) in guids.iter().enumerate() {
        fs::write(at.join(format!("Assets/{n}.meta")), format!("fileFormatVersion: 2\nguid: {guid}\n")).expect("write");
    }
}

fn at(path: &str) -> PackageAt {
    PackageAt { path: path.to_string(), member: None }
}

#[test]
fn a_project_says_how_much_of_a_package_it_has() {
    let place = Place::new();
    outfit(&place, "outfit.unitypackage");
    let mine = place.outside.join("mine");
    project(&mine.join("Kohaku"), &[HAT, LACE, FOLDER]);
    project(&mine.join("Lumi"), &[FOLDER, LACE]);
    setting_set_in(&place.library, SETTING, &mine.to_string_lossy()).expect("set");

    let projects = Projects::default();
    let listed = unity_projects_in(&place.library, &registry(), &projects, None, Some(SETTING)).expect("list");
    let has = |name: &str| {
        let project = listed.iter().find(|project| project.name == name).expect("listed");
        unity_imported_in(&place.library, &projects, &project.key, &[at("outfit.unitypackage"), at("gone")], Look::Changed)
            .expect("asked")
            .expect("read")
    };
    assert_eq!(has("Kohaku"), [Some(ImportedView { present: 2, total: 2 }), None]);
    assert_eq!(has("Lumi"), [Some(ImportedView { present: 1, total: 2 }), None], "a shared folder is not an import");
}

#[test]
fn a_project_the_hub_lists_and_a_named_folder_holds_is_listed_once() {
    let place = Place::new();
    let one = place.outside.join("Kohaku");
    project(&one, &[]);
    let hub = place.outside.join("projects-v1.json");
    let gone = place.outside.join("deleted long ago");
    let list = serde_json::json!({"schema_version": "v1", "data": {
        "a": {"path": one.to_string_lossy()}, "b": {"path": gone.to_string_lossy()}}});
    fs::write(&hub, list.to_string()).expect("write");
    setting_set_in(&place.library, SETTING, &place.outside.to_string_lossy()).expect("set");

    let projects = Projects::default();
    let listed = unity_projects_in(&place.library, &registry(), &projects, Some(&hub), Some(SETTING)).expect("list");
    assert_eq!(listed.iter().map(|project| project.name.as_str()).collect::<Vec<_>>(), ["Kohaku"]);
    assert_eq!(listed[0].version.as_deref(), Some("2022.3.22f1"));
    let told = serde_json::to_string(&listed).expect("json");
    assert!(!told.contains("outside"), "a plugin was told where a project is: {told}");
}

#[test]
fn only_a_setting_declared_to_be_a_folder_is_looked_in() {
    let place = Place::new();
    setting_set_in(&place.library, "com.example.outfits/depth", &place.outside.to_string_lossy()).expect("set");
    for setting in ["com.example.outfits/depth", "inbox", "com.example.other/projects"] {
        let refused = unity_projects_in(&place.library, &registry(), &Projects::default(), None, Some(setting));
        assert!(matches!(refused, Err(BridgeError::BadRequest(_))), "{setting}");
    }
    let unheard = unity_imported_in(&place.library, &Projects::default(), "/etc", &[], Look::Again);
    assert!(matches!(unheard, Err(BridgeError::NotFound(_))));
}

#[test]
fn a_listing_is_remembered_until_the_package_changes() {
    let place = Place::new();
    outfit(&place, "outfit.unitypackage");
    let first = package_in(&place.library, "outfit.unitypackage", None).expect("read");
    assert_eq!(first.assets.len(), 3);

    let cache = place.root().join(".yukifile/cache/packages-1");
    let kept: Vec<_> = fs::read_dir(&cache).expect("kept").flatten().collect();
    assert_eq!(kept.len(), 1);
    assert_eq!(package_in(&place.library, "outfit.unitypackage", None).expect("recalled"), first);

    fs::write(kept[0].path(), b"half of a listing").expect("damage");
    assert_eq!(package_in(&place.library, "outfit.unitypackage", None).expect("read again"), first);

    let other = fixture::package(&[(HAT, "Assets/hat.fbx", Some(b"another hat"), false)]);
    place.file("outfit.unitypackage", &other);
    assert_eq!(package_in(&place.library, "outfit.unitypackage", None).expect("new").assets.len(), 1);
}

#[test]
fn a_project_is_read_again_when_it_changed_and_not_for_a_question_in_passing() {
    let place = Place::new();
    outfit(&place, "outfit.unitypackage");
    let root = place.outside.join("Kohaku");
    project(&root, &[HAT]);
    setting_set_in(&place.library, SETTING, &place.outside.to_string_lossy()).expect("set");

    let list = |projects: &Projects| {
        unity_projects_in(&place.library, &registry(), projects, None, Some(SETTING)).expect("list").remove(0).key
    };
    let projects = Projects::default();
    let key = list(&projects);
    let ask = |projects: &Projects, look| {
        let answer = unity_imported_in(&place.library, projects, &key, &[at("outfit.unitypackage")], look).expect("asked");
        answer.map(|answer| answer[0].expect("read").present)
    };
    assert_eq!(ask(&projects, Look::Known), None);
    assert_eq!(ask(&projects, Look::Changed), Some(1));

    // Unity says so in its own database when it imports.
    fs::write(root.join("Assets/lace.meta"), format!("guid: {LACE}")).expect("write");
    fs::create_dir_all(root.join("Library")).expect("mkdir");
    fs::write(root.join("Library/ArtifactDB"), "x").expect("write");
    let later = std::time::SystemTime::now() + std::time::Duration::from_secs(5);
    fs::File::options().write(true).open(root.join("Library/ArtifactDB")).expect("open").set_modified(later).expect("date");

    let reopened = Projects::default();
    list(&reopened);
    assert_eq!(ask(&reopened, Look::Known), Some(1), "what was found is kept for the next start");
    assert_eq!(ask(&reopened, Look::Changed), Some(2));
}
