//! Unpacking, and clearing away what a library no longer needs.

mod common;

use std::fs;
use std::io::{Cursor, Write};

use common::Place;
use yukifile::bridge::commands::object_get_in;
use yukifile::bridge::deeds::{deed_flip_in, deed_gather_in, deed_list_in};
use yukifile::bridge::files::{file_bring_in, file_recycle_in};
use yukifile::bridge::look::{archive_member_out, unitypackage_previews_out};
use yukifile::bridge::objects::object_value_set_in;
use yukifile::bridge::tidy::*;
use yukifile::bridge::unpack::{archive_unpack_in, archive_unpacked_in};
use yukifile::files::transfer::Take;
use yukifile::bridge::BridgeError;
use yukifile::commands::unitypackage::fixture::package;

fn zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in entries {
        writer.start_file(*name, zip::write::SimpleFileOptions::default()).expect("start");
        writer.write_all(bytes).expect("write");
    }
    writer.finish().expect("finish").into_inner()
}

fn undo(place: &Place) {
    let last = deed_list_in(&place.library, None, 1).expect("list")[0].id;
    deed_flip_in(&place.library, last).expect("undo");
}

fn strings(all: &[&str]) -> Vec<String> {
    all.iter().map(|one| one.to_string()).collect()
}

#[test]
fn what_comes_out_of_an_archive_is_one_more_place_of_the_same_thing() {
    let place = Place::new();
    place.file("in/dress.zip", &zip(&[("Night Dress/a.txt", b"a"), ("Night Dress/tex/b.txt", b"b"), ("__MACOSX/x", b"")]));
    place.file("in/loose.zip", &zip(&[("a.txt", b"a"), ("b.txt", b"b")]));
    let dress = place.object(&["in/dress.zip"]);

    let view = archive_unpack_in(&place.library, &strings(&["in/dress.zip", "in/loose.zip"]), false).expect("unpack");

    // One folder in it is that folder; loose files get one with its name.
    assert_eq!(view.folders, ["in/Night Dress", "in/loose"]);
    assert!(place.has("in/Night Dress/tex/b.txt") && place.has("in/loose/a.txt"));
    assert_eq!(place.paths_of(dress), ["in/Night Dress", "in/dress.zip"]);
    let left_over = fs::read_dir(place.root().join(".yukifile/incoming")).expect("incoming").count();
    assert_eq!(left_over, 0);

    undo(&place);
    assert!(!place.has("in/Night Dress") && !place.has("in/loose") && place.has("in/dress.zip"));
    assert_eq!(place.paths_of(dress), ["in/dress.zip"]);
}

#[test]
fn unpacking_and_recycling_the_archive_is_one_deed() {
    let place = Place::new();
    place.file("dress.zip", &zip(&[("a.txt", b"a")])).file("dress/theirs", b"x");
    let dress = place.object(&["dress.zip"]);

    let view = archive_unpack_in(&place.library, &strings(&["dress.zip"]), true).expect("unpack");

    assert_eq!(view.folders, ["dress (2)"], "it went into a folder that was there");
    assert_eq!(place.paths_of(dress), ["dress (2)"]);
    assert!(!place.has("dress.zip"));
    undo(&place);
    assert!(place.has("dress.zip") && !place.has("dress (2)"));
    assert_eq!(place.paths_of(dress), ["dress.zip"]);
}

#[test]
fn a_download_moved_in_recorded_and_unpacked_goes_home_with_one_undo() {
    let place = Place::new();
    let download = place.outside.join("dress.zip");
    fs::write(&download, zip(&[("a.txt", b"a")])).expect("download");
    let before = place.file("elsewhere", b"x").object(&["elsewhere"]);
    let since = deed_list_in(&place.library, None, 1).expect("list")[0].id;

    file_bring_in(&place.library, &[download.display().to_string()], "", Take::Move).expect("bring");
    let dress = place.object(&["dress.zip"]);
    archive_unpack_in(&place.library, &strings(&["dress.zip"]), true).expect("unpack");
    assert!(place.has("dress/a.txt") && !place.has("dress.zip") && !download.exists());

    assert!(deed_gather_in(&place.library, since, "file.bring").expect("gather"));
    let [ref all, ref older] = deed_list_in(&place.library, None, 2).expect("list")[..] else { panic!("two") };
    assert_eq!((all.kind.as_str(), older.id), ("file.bring", since));

    undo(&place);
    assert!(download.exists() && !place.has("dress") && !place.has("dress.zip"));
    assert!(object_get_in(&place.library, dress).is_err());
    assert!(object_get_in(&place.library, before).is_ok());
    undo(&place);
    assert!(place.has("dress/a.txt") && !download.exists());
    assert_eq!(place.paths_of(dress), ["dress"]);
}

#[test]
fn deeds_are_left_apart_when_one_was_undone_or_there_is_only_one() {
    let place = Place::new();
    place.file("a", b"a").file("b", b"b").object(&["a"]);
    assert!(!deed_gather_in(&place.library, 0, "object.create").expect("gather"));
    undo(&place);
    place.object(&["b"]);
    assert!(!deed_gather_in(&place.library, 0, "object.create").expect("gather"));
    assert_eq!(deed_list_in(&place.library, None, 9).expect("list").len(), 2);
}

#[test]
fn an_archive_that_cannot_be_unpacked_stops_none_of_the_others() {
    let place = Place::new();
    place
        .file("bad.zip", b"not a zip")
        .file("out.zip", &zip(&[("../../up.txt", b"x")]))
        .file("good.zip", &zip(&[("new: b?.txt", b"a"), ("A/x", b"1"), ("con", b"2")]));

    let view = archive_unpack_in(&place.library, &strings(&["bad.zip", "out.zip", "good.zip"]), true).expect("unpack");

    assert_eq!(view.folders, ["good"]);
    assert_eq!(view.failed.len(), 2);
    assert!(view.failed.iter().all(|(_, error)| matches!(error, BridgeError::NotAnArchive(_))), "{:?}", view.failed);
    assert!(place.has("bad.zip") && place.has("out.zip") && !place.has("good.zip"));
    // Names the disk refuses came out as ones that read the same.
    assert!(place.has("good/new： b？.txt") && place.has("good/_con"));
}

#[test]
fn an_archive_is_spare_only_while_every_byte_of_it_lies_unpacked() {
    let place = Place::new();
    let bytes = zip(&[("Dress/a.txt", b"aaaa"), ("Dress/b/c.txt", b"cc"), (".DS_Store", b"mac")]);
    place.file("x/dress.zip", &bytes).file("x/Dress/a.txt", b"aaaa").file("x/Dress/b/c.txt", b"cc");
    place.file("x/hat.zip", &zip(&[("h.txt", b"h")])).file("x/hat/h.txt", b"h").file("x/hat/more.txt", b"more");
    place.file("y/dress.zip", &bytes).file("elsewhere/a.txt", b"aaaa").file("elsewhere/b/c.txt", b"cc");
    let both = place.object(&["y/dress.zip", "elsewhere"]);
    let all = strings(&["x/dress.zip", "x/hat.zip", "y/dress.zip", "missing.zip"]);

    let found = archive_unpacked_in(&place.library, &all).expect("look");
    let pairs: Vec<_> = found.iter().map(|one| (one.archive.as_str(), one.folder.as_str())).collect();
    assert_eq!(pairs, [("x/dress.zip", "x/Dress"), ("x/hat.zip", "x/hat"), ("y/dress.zip", "elsewhere")]);
    assert_eq!(found[2].folder_object, Some(both.to_string()));
    assert_eq!(found[0].size, bytes.len() as u64);

    // The same size and another word is another file.
    place.file("x/Dress/a.txt", b"bbbb");
    fs::remove_file(place.root().join("x/hat/h.txt")).expect("remove");
    let found = archive_unpacked_in(&place.library, &all).expect("look");
    assert_eq!(found.len(), 1);
}

#[test]
fn empty_folders_are_found_from_the_outside_and_come_back() {
    let place = Place::new();
    place.file("full/a.txt", b"a");
    for folder in ["full/hollow", "empty/deep/er", "known", "outer/known"] {
        fs::create_dir_all(place.root().join(folder)).expect("mkdir");
    }
    place.object(&["known"]);
    place.object(&["outer/known"]);

    assert_eq!(folder_empty_in(&place.library).expect("look"), ["empty", "full/hollow"]);

    // One of them was put to use between looking and clearing.
    place.file("full/hollow/new.txt", b"n");
    let gone = folder_clear_in(&place.library, &strings(&["empty", "full/hollow", "full"])).expect("clear");
    assert_eq!(gone, 1);
    assert!(!place.has("empty") && place.has("full/hollow/new.txt"));

    undo(&place);
    assert!(place.has("empty/deep/er"));
}

#[test]
fn entries_whose_files_are_gone_are_listed_and_forgotten_together() {
    let place = Place::new();
    place.file("a.zip", b"a").file("b.zip", b"b").file("c.zip", b"c");
    let [a, b, _c] = [&["a.zip"], &["b.zip"], &["c.zip"]].map(|at| place.object(at));
    object_value_set_in(&place.library, a, "note", "kept").expect("note");
    file_recycle_in(&place.library, &strings(&["a.zip", "b.zip"]), false).expect("recycle");

    assert_eq!(object_placeless_in(&place.library).expect("look"), [a.to_string(), b.to_string()]);
    assert_eq!(objects_forget_in(&place.library, &[a, b]).expect("forget"), 2);
    assert!(object_placeless_in(&place.library).expect("look").is_empty());

    undo(&place);
    assert!(object_get_in(&place.library, a).is_ok() && object_get_in(&place.library, b).is_ok());
}

#[test]
fn two_entries_become_one_and_two_again() {
    let place = Place::new();
    place.file("Dress/a.txt", b"a").file("Dress.zip", b"zip");
    let [folder, zip] = [&["Dress"], &["Dress.zip"]].map(|at| place.object(at));
    object_value_set_in(&place.library, zip, "price", "2000").expect("price");

    objects_merge_in(&place.library, folder, &[folder, zip]).expect("merge");
    assert_eq!(place.paths_of(folder), ["Dress", "Dress.zip"]);
    assert!(object_get_in(&place.library, zip).is_err());

    undo(&place);
    assert_eq!(place.paths_of(folder), ["Dress"]);
    assert_eq!(place.paths_of(zip), ["Dress.zip"]);
    let kept = object_get_in(&place.library, zip).expect("object");
    assert!(format!("{kept:?}").contains("2000"));
    let into = object_get_in(&place.library, folder).expect("object");
    assert!(!format!("{into:?}").contains("2000"));
}

#[test]
fn looking_inside_copies_out_only_what_is_looked_at() {
    let place = Place::new();
    place.file("coat.zip", &zip(&[("coat/read me?.txt", b"hello"), ("coat/big.bin", &[7; 64])]));
    let out = place.outside.join("looked");

    let copy = archive_member_out(&place.library, "coat.zip", "coat/read me?.txt", &out).expect("copy");
    assert_eq!(fs::read(&copy).expect("read"), b"hello");
    assert!(copy.starts_with(&out));
    assert!(archive_member_out(&place.library, "coat.zip", "coat/nothing.txt", &out).is_err());
    assert!(archive_member_out(&place.library, "../coat.zip", "coat/big.bin", &out).is_err());
}

#[test]
fn a_packages_pictures_come_out_by_guid_and_never_by_its_own_spelling() {
    let place = Place::new();
    let bytes = package(&[("a1", "Assets/a.mat", Some(b"1"), true), ("%2e%2e", "Assets/evil.mat", Some(b"2"), true)]);
    place.file("coat.unitypackage", &bytes);
    let out = place.outside.join("looked");

    let found = unitypackage_previews_out(&place.library, "coat.unitypackage", None, &out).expect("previews");
    assert_eq!(found.iter().map(|(guid, _)| guid.as_str()).collect::<Vec<_>>(), ["a1", "%2e%2e"]);
    assert!(found.iter().all(|(guid, path)| path.starts_with(&out) && !path.ends_with(guid)));
}
