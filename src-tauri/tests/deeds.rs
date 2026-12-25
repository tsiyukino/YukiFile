//! Undoing what a person did, through the bridge: rows and files together.

mod common;

use std::fs;

use common::Place;
use yukifile::bridge::arrange::file_arrange_in;
use yukifile::bridge::commands::{import_propose_in, object_get_in};
use yukifile::bridge::covers::{cover_set_in, CoverSource};
use yukifile::bridge::deeds::{deed_flip_in, deed_list_in, DeedView};
use yukifile::bridge::files::*;
use yukifile::bridge::objects::*;
use yukifile::bridge::terms::{term_create_in, term_merge_in};
use yukifile::bridge::BridgeError;
use yukifile::files::arrange::Relocation;
use yukifile::files::transfer::Take;
use yukifile::store::edges;

fn last(place: &Place) -> DeedView {
    deed_list_in(&place.library, None, 1).expect("list").remove(0)
}

fn kinds(place: &Place) -> Vec<String> {
    deed_list_in(&place.library, None, 200).expect("list").into_iter().map(|deed| deed.kind).collect()
}

/// Undo or redo the newest deed.
fn flip(place: &Place) -> DeedView {
    deed_flip_in(&place.library, last(place).id).expect("flip")
}

fn holds(place: &Place, holder: i64, held: i64) -> bool {
    place
        .library
        .with_connection(|c| Ok(edges::to_object(c, held, Some("contains"))?))
        .expect("edges")
        .iter()
        .any(|edge| edge.src == holder)
}

#[test]
fn a_move_is_undone_on_the_disk_and_in_the_library_and_done_again() {
    let place = Place::new();
    place.file("old/dress.zip", b"a").file("new/other", b"b");
    let [old, new, dress] = [&["old"], &["new"], &["old/dress.zip"]].map(|at| place.object(at));
    object_edge_add_in(&place.library, old, "contains", TargetAt::Object { id: dress.to_string() }).expect("edge");
    file_move_in(&place.library, &["old/dress.zip".into()], "new").expect("move");
    assert!(holds(&place, new, dress));

    let deed = flip(&place);
    assert!(deed.undone.is_some());
    assert!(place.has("old/dress.zip") && !place.has("new/dress.zip"));
    assert_eq!(place.paths_of(dress), ["old/dress.zip"]);
    assert!(holds(&place, old, dress) && !holds(&place, new, dress));

    assert_eq!(flip(&place).undone, None);
    assert!(place.has("new/dress.zip") && !place.has("old/dress.zip"));
    assert_eq!(place.paths_of(dress), ["new/dress.zip"]);
}

#[test]
fn what_was_recycled_comes_back_with_everything_known_about_it() {
    let place = Place::new();
    place.file("a.zip", b"bytes").file("b.zip", b"more");
    let [a, b] = [&["a.zip"], &["b.zip"]].map(|at| place.object(at));
    object_value_set_in(&place.library, a, "note", "bought at a fair").expect("note");
    file_recycle_in(&place.library, &["a.zip".into(), "b.zip".into()], true).expect("recycle");
    assert!(object_get_in(&place.library, a).is_err());

    flip(&place);

    assert_eq!(fs::read(place.root().join("a.zip")).expect("read"), b"bytes");
    assert_eq!(place.paths_of(b), ["b.zip"]);
    let kept = object_get_in(&place.library, a).expect("object");
    assert!(format!("{kept:?}").contains("bought at a fair"));
}

#[test]
fn undoing_refuses_when_something_was_changed_since() {
    let place = Place::new();
    place.file("a.zip", b"a");
    let object = place.object(&["a.zip"]);
    file_rename_in(&place.library, "a.zip", "b.zip").expect("rename");
    let first = last(&place).id;
    file_rename_in(&place.library, "b.zip", "c.zip").expect("rename");
    let second = last(&place).id;

    let refused = deed_flip_in(&place.library, first);

    assert!(matches!(refused, Err(BridgeError::ChangedSince(Some(by))) if by == second), "{refused:?}");
    assert!(place.has("c.zip"));
    assert_eq!(place.paths_of(object), ["c.zip"]);

    deed_flip_in(&place.library, second).expect("the later one");
    deed_flip_in(&place.library, first).expect("and then the first");
    assert_eq!(place.paths_of(object), ["a.zip"]);
}

#[test]
fn undoing_refuses_when_the_disk_changed_and_leaves_the_library_as_it_was() {
    let place = Place::new();
    place.file("a.zip", b"a");
    let object = place.object(&["a.zip"]);
    file_rename_in(&place.library, "a.zip", "b.zip").expect("rename");
    place.file("a.zip", b"somebody put this here");

    assert!(matches!(deed_flip_in(&place.library, last(&place).id), Err(BridgeError::NotChanged(_))));

    assert_eq!(place.paths_of(object), ["b.zip"]);
    assert!(last(&place).undone.is_none());
}

#[test]
fn what_was_copied_in_goes_to_the_bin_and_what_was_moved_in_goes_home() {
    let place = Place::new();
    let theirs = place.outside.join("pack.zip");
    fs::write(&theirs, b"pack").expect("write");
    let from = [theirs.display().to_string()];

    file_bring_in(&place.library, &from, "", Take::Copy).expect("copy");
    flip(&place);
    assert!(!place.has("pack.zip") && theirs.exists());

    file_bring_in(&place.library, &from, "", Take::Move).expect("move");
    assert!(place.has("pack.zip") && !theirs.exists());
    flip(&place);
    assert!(!place.has("pack.zip"));
    assert_eq!(fs::read(&theirs).expect("read"), b"pack");
}

#[test]
fn a_folder_made_by_mistake_goes_unless_it_has_been_used() {
    let place = Place::new();
    folder_create_in(&place.library, "", "one").expect("make");
    flip(&place);
    assert!(!place.has("one"));

    folder_create_in(&place.library, "", "two").expect("make");
    place.file("two/theirs", b"x");
    flip(&place);
    assert!(place.has("two/theirs"));
}

#[test]
fn terms_folded_together_come_apart_again() {
    let place = Place::new();
    place.file("a.zip", b"a");
    let object = place.object(&["a.zip"]);
    let one = term_create_in(&place.library, "avatar", "Karin").expect("term").id;
    let two = term_create_in(&place.library, "avatar", "Carin").expect("term").id;
    let to = |term: &str| TargetAt::Term { vocab: "avatar".into(), term: term.into() };
    object_edge_add_in(&place.library, object, "supports", to(&two)).expect("edge");
    term_merge_in(&place.library, "avatar", &two, &one).expect("merge");

    flip(&place);

    let edges = place.library.with_connection(|c| Ok(edges::from(c, object, Some("supports"))?)).expect("edges");
    assert_eq!(edges.len(), 1);
    assert_eq!(edges[0].target, edges::Target::Term { vocab: "avatar".into(), id: two });
}

#[test]
fn what_changed_nothing_is_not_listed_and_neither_is_a_cover_found_by_itself() {
    let place = Place::new();
    let mut png = std::io::Cursor::new(Vec::new());
    image::RgbImage::new(4, 4).write_to(&mut png, image::ImageFormat::Png).expect("png");
    place.file("a.png", &png.into_inner());
    let object = place.object(&["a.png"]);
    object_value_set_in(&place.library, object, "title", "One").expect("set");
    object_value_set_in(&place.library, object, "title", "One").expect("same");
    let cover = || CoverSource::File { path: "a.png".into() };

    cover_set_in(&place.library, object, cover(), true).expect("found");
    assert_eq!(kinds(&place), ["object.value.set", "object.create"]);

    cover_set_in(&place.library, object, cover(), false).expect("chosen");
    assert_eq!(kinds(&place)[0], "cover.set");
}

#[test]
fn a_plugin_working_through_a_library_is_one_deed_a_source() {
    let place = Place::new();
    let propose = |source: &str, path: &str| {
        let document = format!(
            r#"{{"version":1,"source":{source:?},"objects":[{{"paths":[{path:?}],"values":{{"title":{path:?}}}}}]}}"#
        );
        import_propose_in(&place.library, "x".into(), document).expect("propose");
    };
    propose("booth:1", "a");
    propose("booth:2", "b");
    propose("scan", "c");

    let deeds = deed_list_in(&place.library, None, 10).expect("list");
    assert_eq!(deeds.len(), 2);
    assert_eq!(deeds[1].detail["created"], 2);

    deed_flip_in(&place.library, deeds[1].id).expect("undo");
    let left = place.library.with_connection(|c| {
        Ok(c.query_row("SELECT count(*) FROM objects", [], |row| row.get::<_, i64>(0))?)
    });
    assert_eq!(left.expect("count"), 1);
}

#[test]
fn a_deed_says_what_it_was_done_to() {
    let place = Place::new();
    place.file("a.zip", b"a");
    let object = place.object(&["a.zip"]);
    object_value_set_in(&place.library, object, "title", "Night Dress").expect("title");
    object_forget_in(&place.library, object).expect("forget");

    let deed = last(&place);
    assert_eq!(deed.detail["name"], "Night Dress");
    assert_eq!(deed.detail["object"], object.to_string());
    flip(&place);
    assert!(object_get_in(&place.library, object).is_ok());
}

fn moves(all: &[(&str, &str)]) -> Vec<Relocation> {
    all.iter().map(|(from, to)| Relocation { from: from.to_string(), to: to.to_string() }).collect()
}

#[test]
fn arranging_files_a_library_and_one_undo_puts_it_all_back() {
    let place = Place::new();
    place.file("in/a.zip", b"a").file("in/b.zip", b"b").file("Hats/x", b"x");
    let [a, b, inbox, hats] = [&["in/a.zip"], &["in/b.zip"], &["in"], &["Hats"]].map(|at| place.object(at));
    object_edge_add_in(&place.library, inbox, "contains", TargetAt::Object { id: a.to_string() }).expect("edge");

    let view = file_arrange_in(
        &place.library,
        &moves(&[("in/a.zip", "Hats/Night/a.zip"), ("in/b.zip", "Hats/b.zip"), ("in", "Old")]),
        true,
    )
    .expect("arrange");

    assert_eq!((view.moved, view.cleared), (3, 0));
    assert_eq!(place.paths_of(a), ["Hats/Night/a.zip"]);
    assert!(!holds(&place, inbox, a), "its old folder still holds it");
    assert!(holds(&place, hats, b));
    assert_eq!(kinds(&place)[0], "file.arrange");

    flip(&place);
    assert_eq!([a, b, inbox].map(|object| place.paths_of(object).remove(0)), ["in/a.zip", "in/b.zip", "in"]);
    assert!(place.has("in/a.zip") && !place.has("Hats/Night") && !place.has("Old"));
    assert!(holds(&place, inbox, a) && !holds(&place, hats, b));
}

#[test]
fn arranging_clears_folders_it_emptied_and_an_undo_makes_them_again() {
    let place = Place::new();
    place.file("in/deep/a.zip", b"a");
    let a = place.object(&["in/deep/a.zip"]);

    let view = file_arrange_in(&place.library, &moves(&[("in/deep/a.zip", "a.zip")]), true).expect("arrange");
    assert_eq!(view.cleared, 2);
    assert!(!place.has("in"));

    flip(&place);
    assert_eq!(place.paths_of(a), ["in/deep/a.zip"]);
    assert!(place.has("in/deep/a.zip"));
}

#[test]
fn an_arrangement_the_library_cannot_follow_leaves_the_disk_alone() {
    let place = Place::new();
    place.file("a.zip", b"a").file("b.zip", b"b").file("ghost.zip", b"g");
    let a = place.object(&["a.zip"]);
    place.object(&["ghost.zip"]);
    fs::remove_file(place.root().join("ghost.zip")).expect("remove");

    // Nothing is at ghost.zip on the disk, and the library remembers one.
    let refused = file_arrange_in(&place.library, &moves(&[("b.zip", "c.zip"), ("a.zip", "ghost.zip")]), false);

    assert!(matches!(refused, Err(BridgeError::PathTaken(_))), "{refused:?}");
    assert!(place.has("a.zip") && place.has("b.zip") && !place.has("c.zip"));
    assert_eq!(place.paths_of(a), ["a.zip"]);
    assert_eq!(kinds(&place).iter().filter(|kind| *kind == "file.arrange").count(), 0);
}

#[test]
fn arranging_stays_inside_the_library() {
    let place = Place::new();
    place.file("a.zip", b"a");
    for to in ["../a.zip", ".yukifile/a.zip", "x/../../a.zip", "", "x/", "/a.zip"] {
        assert!(file_arrange_in(&place.library, &moves(&[("a.zip", to)]), false).is_err(), "{to:?}");
    }
    assert!(place.has("a.zip"));
}
