//! Tending a vocabulary through the bridge.

mod common;

use common::Place;
use yukifile::bridge::commands::{object_edges_in, term_objects_in, term_resolve_in};
use yukifile::bridge::objects::{object_edge_add_in, TargetAt};
use yukifile::bridge::terms::*;
use yukifile::bridge::BridgeError;

fn point(place: &Place, object: i64, kind: &str, term: &str) {
    let target = TargetAt::Term { vocab: "tag".into(), term: term.into() };
    object_edge_add_in(&place.library, object, kind, target).expect("edge");
}

fn means(place: &Place, surface: &str) -> Option<String> {
    term_resolve_in(&place.library, "tag".into(), surface.into()).expect("resolve")
}

#[test]
fn a_typed_name_makes_a_term_once() {
    let place = Place::new();

    let first = term_create_in(&place.library, "tag", " Night Sky ").expect("create");
    let again = term_create_in(&place.library, "tag", "night sky").expect("create");
    let other = term_create_in(&place.library, "tag", "夜空").expect("create");

    assert_eq!((first.id.as_str(), first.label.as_str()), ("night-sky", "Night Sky"));
    assert_eq!(again, first, "the same word made a second tag");
    assert_eq!(other.id, "夜空");
    assert!(term_create_in(&place.library, "tag", "  ").is_err());
    assert!(term_create_in(&place.library, "a b", "x").is_err());
    assert!(term_create_in(&place.library, "a:b", "x").is_err());
}

#[test]
fn a_renamed_term_still_answers_to_its_old_name() {
    let place = Place::new();
    let tag = term_create_in(&place.library, "tag", "Formal").expect("create");
    let object = place.object(&[]);
    point(&place, object, "tagged", &tag.id);

    term_rename_in(&place.library, "tag", &tag.id, "Evening").expect("rename");

    let details = term_details_in(&place.library, "tag").expect("details");
    assert_eq!(
        details,
        [TermDetailView { id: "formal".into(), label: "Evening".into(), aliases: vec![], uses: 1 }]
    );
    assert_eq!(means(&place, "FORMAL").as_deref(), Some("formal"));
    assert_eq!(means(&place, "evening").as_deref(), Some("formal"));
}

#[test]
fn a_spelling_belongs_to_one_term() {
    let place = Place::new();
    term_create_in(&place.library, "tag", "Red").expect("create");
    term_create_in(&place.library, "tag", "Blue").expect("create");

    term_alias_add_in(&place.library, "tag", "red", "Crimson").expect("alias");

    assert!(matches!(
        term_alias_add_in(&place.library, "tag", "blue", "crimson"),
        Err(BridgeError::BadRequest(_))
    ));
    assert!(matches!(term_rename_in(&place.library, "tag", "blue", "Red"), Err(BridgeError::BadRequest(_))));
    term_alias_remove_in(&place.library, "tag", "CRIMSON").expect("remove");
    assert_eq!(means(&place, "crimson"), None);
}

#[test]
fn merging_moves_every_edge_and_every_spelling() {
    let place = Place::new();
    for (label, alias) in [("Colour", "colours"), ("Color", "colors")] {
        let term = term_create_in(&place.library, "tag", label).expect("create");
        term_alias_add_in(&place.library, "tag", &term.id, alias).expect("alias");
    }
    let (both, one) = (place.object(&[]), place.object(&[]));
    point(&place, both, "tagged", "colour");
    point(&place, both, "tagged", "color");
    point(&place, one, "tagged", "colour");

    term_merge_in(&place.library, "tag", "colour", "color").expect("merge");

    assert_eq!(object_edges_in(&place.library, both).expect("edges").len(), 1);
    assert_eq!(term_objects_in(&place.library, "tag".into(), "color".into()).expect("objects").len(), 2);
    for surface in ["colour", "Colours", "colors", "color"] {
        assert_eq!(means(&place, surface).as_deref(), Some("color"), "{surface}");
    }
    assert!(term_merge_in(&place.library, "tag", "color", "color").is_err());
    assert!(matches!(
        term_merge_in(&place.library, "tag", "colour", "color"),
        Err(BridgeError::NotFound(_))
    ));
}

#[test]
fn forgetting_a_term_unpoints_what_used_it() {
    let place = Place::new();
    let tag = term_create_in(&place.library, "tag", "Old").expect("create");
    let object = place.object(&[]);
    point(&place, object, "tagged", &tag.id);

    term_forget_in(&place.library, "tag", &tag.id).expect("forget");

    assert!(object_edges_in(&place.library, object).expect("edges").is_empty());
    assert!(term_forget_in(&place.library, "tag", &tag.id).is_err());
}
