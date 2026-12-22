//! Changing files through the bridge: the disk and the library, together.

mod common;

use std::fs;
use std::io::Write;
use std::path::Path;

use common::Place;
use yukifile::bridge::commands::object_get_in;
use yukifile::bridge::files::*;
use yukifile::bridge::objects::{object_edge_add_in, TargetAt};
use yukifile::bridge::BridgeError;
use yukifile::files::transfer::Take;

/// A recycle bin for tests: the real one belongs to whoever runs them.
fn shred(path: &Path) -> std::io::Result<()> {
    if path.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) }
}

#[test]
fn renaming_a_folder_takes_the_objects_inside_it_along() {
    let place = Place::new();
    place.file("shop/dress/a.zip", b"a").file("shop/dress 2/b.zip", b"b");
    let folder = place.object(&["shop/dress"]);
    let inner = place.object(&["shop/dress/a.zip"]);
    let neighbour = place.object(&["shop/dress 2/b.zip"]);

    let renamed = file_rename_in(&place.library, "shop/dress", "Night Dress").expect("rename");

    assert_eq!(renamed, "shop/Night Dress");
    assert!(place.has("shop/Night Dress/a.zip") && !place.has("shop/dress"));
    assert_eq!(place.paths_of(folder), ["shop/Night Dress"]);
    assert_eq!(place.paths_of(inner), ["shop/Night Dress/a.zip"]);
    assert_eq!(place.paths_of(neighbour), ["shop/dress 2/b.zip"], "a longer name was taken for a child");
}

#[test]
fn a_rename_onto_something_else_changes_nothing() {
    let place = Place::new();
    place.file("a.zip", b"a").file("b.zip", b"b");
    let object = place.object(&["a.zip"]);

    let refused = file_rename_in(&place.library, "a.zip", "b.zip");

    assert!(matches!(refused, Err(BridgeError::NotChanged(_))), "{refused:?}");
    assert_eq!(fs::read(place.root().join("b.zip")).expect("read"), b"b");
    assert_eq!(place.paths_of(object), ["a.zip"]);
}

#[test]
fn a_name_is_a_name_and_not_a_way_out() {
    let place = Place::new();
    place.file("a.zip", b"a");
    for name in ["../a.zip", "sub/a.zip", r"..\a.zip", "", "con", "a."] {
        assert!(file_rename_in(&place.library, "a.zip", name).is_err(), "{name:?}");
    }
    assert!(place.has("a.zip"));
}

#[test]
fn nothing_reaches_outside_the_library_or_into_its_own_data() {
    let place = Place::new();
    place.file("a.zip", b"a").file(".yukifile/library.db", b"db");
    fs::write(place.outside.join("theirs.txt"), b"x").expect("write");

    for path in ["../outside/theirs.txt", "..", ".", "", ".yukifile", ".yukifile/library.db", ".YUKIFILE/library.db"] {
        assert!(file_rename_in(&place.library, path, "mine").is_err(), "renamed {path:?}");
        assert!(file_recycle_in(&place.library, &[path.to_string()], true, shred).is_err(), "recycled {path:?}");
    }
    for into in ["../outside", ".yukifile"] {
        assert!(file_move_in(&place.library, &["a.zip".into()], into).is_err(), "moved into {into:?}");
        assert!(folder_create_in(&place.library, into, "new").is_err(), "made one in {into:?}");
    }
    assert!(place.outside.join("theirs.txt").exists() && place.has(".yukifile/library.db") && place.has("a.zip"));
}

#[test]
fn moving_several_is_all_or_none_when_one_is_in_the_way() {
    let place = Place::new();
    place.file("one.zip", b"1").file("two.zip", b"2").file("to/two.zip", b"other");
    let one = place.object(&["one.zip"]);

    let refused = file_move_in(&place.library, &["one.zip".into(), "two.zip".into()], "to");
    assert!(matches!(refused, Err(BridgeError::NotChanged(_))));
    assert_eq!(place.paths_of(one), ["one.zip"]);
    assert!(place.has("one.zip"));

    let moved = file_move_in(&place.library, &["one.zip".into()], "to").expect("move");
    assert_eq!(moved, ["to/one.zip"]);
    assert_eq!(place.paths_of(one), ["to/one.zip"]);
}

#[test]
fn moving_to_the_top_and_making_a_folder() {
    let place = Place::new();
    place.file("deep/er/a.zip", b"a");

    assert_eq!(file_move_in(&place.library, &["deep/er/a.zip".into()], "").expect("move"), ["a.zip"]);
    assert_eq!(folder_create_in(&place.library, "deep", "new").expect("make"), "deep/new");
    assert!(place.root().join("deep/new").is_dir());
    assert!(matches!(folder_create_in(&place.library, "deep", "new"), Err(BridgeError::NotChanged(_))));
    assert!(file_move_in(&place.library, &["deep".into()], "deep/new").is_err(), "a folder went inside itself");
}

#[test]
fn recycling_forgets_only_what_has_nothing_left() {
    let place = Place::new();
    place.file("gone.zip", b"a").file("pair.zip", b"b").file("pair/x", b"c").file("group/m.zip", b"d");
    let gone = place.object(&["gone.zip"]);
    let pair = place.object(&["pair", "pair.zip"]);
    let group = place.object(&["group"]);
    object_edge_add_in(&place.library, group, "contains", TargetAt::Object { id: pair.to_string() }).expect("edge");

    let view = file_recycle_in(
        &place.library,
        &["gone.zip".into(), "pair.zip".into(), "group".into()],
        true,
        shred,
    )
    .expect("recycle");

    assert_eq!(view, RecycleView { recycled: 3, forgotten: 1 });
    assert!(matches!(object_get_in(&place.library, gone), Err(BridgeError::NoSuchObject(_))));
    assert_eq!(place.paths_of(pair), ["pair"]);
    assert!(object_get_in(&place.library, group).is_ok(), "a grouping went with its folder");
}

#[test]
fn recycling_can_keep_what_was_written_about_a_thing() {
    let place = Place::new();
    place.file("a/one.zip", b"a");
    let object = place.object(&["a/one.zip"]);

    // The folder and something in it: the second is already gone by its turn.
    let view = file_recycle_in(&place.library, &["a".into(), "a/one.zip".into()], false, shred).expect("recycle");

    assert_eq!(view, RecycleView { recycled: 1, forgotten: 0 });
    assert!(object_get_in(&place.library, object).is_ok());
    assert!(place.paths_of(object).is_empty());
}

#[test]
fn what_the_bin_refuses_stays_in_the_library() {
    let place = Place::new();
    place.file("a.zip", b"a");
    let object = place.object(&["a.zip"]);
    let full = |_: &Path| Err(std::io::Error::other("the bin is full"));

    assert!(matches!(
        file_recycle_in(&place.library, &["a.zip".into()], true, full),
        Err(BridgeError::NotChanged(_))
    ));
    assert_eq!(place.paths_of(object), ["a.zip"]);
}

#[test]
fn things_come_in_from_outside_and_not_from_inside() {
    let place = Place::new();
    place.file("inbox/pack.zip", b"old");
    let theirs = place.outside.join("pack.zip");
    fs::write(&theirs, b"new").expect("write");
    let from = [theirs.display().to_string()];

    let copied = file_bring_in(&place.library, &from, "inbox", Take::Copy, shred).expect("copy");
    assert_eq!(copied, ["inbox/pack (2).zip"]);
    assert!(theirs.exists());

    let moved = file_bring_in(&place.library, &from, "", Take::Move, shred).expect("move");
    assert_eq!(moved, ["pack.zip"]);
    assert!(!theirs.exists());

    let inside = [place.root().join("pack.zip").display().to_string()];
    assert!(matches!(
        file_bring_in(&place.library, &inside, "inbox", Take::Copy, shred),
        Err(BridgeError::BadRequest(_))
    ));
}

#[test]
fn duplicates_add_up() {
    let place = Place::new();
    place.file("a.zip", &[1; 100]).file("b/a.zip", &[1; 100]).file("c.zip", &[2; 100]);

    let view = file_duplicates_in(&place.library, 1);

    assert_eq!(view.wasted, 100);
    assert_eq!(view.groups[0].paths, ["a.zip", "b/a.zip"]);
    assert!(view.unreadable.is_empty());
}

#[test]
fn a_member_is_opened_as_a_copy_under_its_own_name() {
    let place = Place::new();
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    zip.start_file("inner/pack.unitypackage", zip::write::SimpleFileOptions::default()).expect("start");
    zip.write_all(b"package").expect("write");
    place.file("a.zip", &zip.finish().expect("finish").into_inner());
    let under = place.outside.join("opened");

    let copy = openable(&place.library, "a.zip", Some("inner/pack.unitypackage"), &under).expect("open");
    assert_eq!(copy.file_name().expect("name"), "pack.unitypackage");
    assert_eq!(fs::read(&copy).expect("read"), b"package");
    assert!(copy.starts_with(&under));

    let loose = openable(&place.library, "a.zip", None, &under).expect("open");
    assert_eq!(loose, place.root().join("a.zip"));
    assert!(openable(&place.library, "a.zip", Some("../../up"), &under).is_err());
    assert!(openable(&place.library, "../outside", None, &under).is_err());
}
