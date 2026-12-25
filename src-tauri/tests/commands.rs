//! The commands, run.
//!
//! `boundary.rs` reads source and asks whether the command surface is shaped
//! right. `confinement.rs` asks whether a path is refused. Neither runs a
//! command, so until this file existed nine functions were listed,
//! implemented, registered, documented — and never executed.
//!
//! These call the `_in` forms, which take `&Library` rather than Tauri's
//! `State`. That split is why the commands are testable at all: a `State`
//! cannot be built outside a running app, and the annotated wrappers do
//! nothing but unwrap one.

use std::collections::BTreeMap;
use std::fs;
use std::io::Write;

use rusqlite::Connection;
use yukifile::bridge::commands::*;
use yukifile::bridge::error::BridgeError;
use yukifile::bridge::Library;
use yukifile::store::id::SystemClock;
use yukifile::store::schema;
use yukifile::store::values::Values;

/// A library with a real schema, rooted in a temporary directory.
fn library() -> (Library, Dir) {
    let dir = Dir::new();
    let mut connection = Connection::open_in_memory().expect("open");
    schema::migrate(&mut connection).expect("migrate");
    connection
        .pragma_update(None, "foreign_keys", true)
        .expect("foreign keys");

    (Library::new(dir.path(), connection).expect("library"), dir)
}

/// An object carrying the given values, returning its id.
fn object_with(library: &Library, values: &[(&str, &str)]) -> i64 {
    library
        .with_connection(|connection| {
            let mut store = Values::new();
            let id = store.create_object(connection).expect("create");
            for (path, value) in values {
                store.set(connection, id, path, value).expect("set");
            }
            Ok(id)
        })
        .expect("build object")
}

#[test]
fn an_objects_values_come_back_under_their_stored_paths() {
    // Not flattened. A panel rendering its own property's region wants
    // `booth#1/title`, not whichever title won.
    let (library, _dir) = library();
    let id = object_with(&library, &[("title", "BY LANTERN"), ("booth#1/title", "shop name")]);

    let view = object_get_in(&library, id).expect("get");

    let mut paths: Vec<&str> = view.values.iter().map(|v| v.path.as_str()).collect();
    paths.sort();
    assert_eq!(paths, ["booth#1/title", "title"]);
}

#[test]
fn an_object_with_no_values_is_not_the_same_as_no_object() {
    // A panel has to tell "nothing here yet" from "this id is wrong", and
    // both would be an empty list if the command did not check.
    let (library, _dir) = library();
    let empty = object_with(&library, &[]);

    assert_eq!(object_get_in(&library, empty).expect("get").values.len(), 0);
    assert!(matches!(
        object_get_in(&library, 99_999),
        Err(BridgeError::NoSuchObject(_))
    ));
}

#[test]
fn listing_leaves_out_ids_it_cannot_find() {
    // A grid asking for forty objects while one is being deleted should draw
    // thirty-nine, not fail.
    let (library, _dir) = library();
    let first = object_with(&library, &[("title", "one")]);
    let second = object_with(&library, &[("title", "two")]);

    let found = object_list_in(&library, vec![first, 99_999, second]).expect("list");

    assert_eq!(found.len(), 2);
    assert_eq!(found.iter().map(|o| o.id).collect::<Vec<_>>(), [first, second]);
}

#[test]
fn listing_nothing_is_not_an_error() {
    let (library, _dir) = library();

    assert!(object_list_in(&library, vec![]).expect("list").is_empty());
}

#[test]
fn an_edge_to_a_term_comes_back_tagged() {
    // A plugin switches on the tag in TypeScript. A term edge and an object
    // edge have to be distinguishable without guessing from which field is
    // present.
    use yukifile::store::edges::{self, Target};
    use yukifile::store::vocab;

    let (library, _dir) = library();
    let outfit = object_with(&library, &[("title", "Cinder Maid")]);

    library
        .with_connection(|connection| {
            vocab::put_term(connection, "avatar", "manuka", "マヌカ").expect("term");
            edges::add(
                connection,
                outfit,
                "supports",
                &Target::Term { vocab: "avatar".into(), id: "manuka".into() },
            )
            .expect("edge");
            Ok(())
        })
        .expect("setup");

    let found = object_edges_in(&library, outfit).expect("edges");

    assert_eq!(found.len(), 1);
    assert_eq!(found[0].kind, "supports");
    let json = serde_json::to_value(&found[0]).expect("serialise");
    assert_eq!(json["target"], "term");
    assert_eq!(json["vocab"], "avatar");
    assert_eq!(json["term"], "manuka");
}

#[test]
fn an_alias_resolves_to_its_term() {
    // 桔梗 / Kikyo / Kikyou are one avatar. A plugin reading filenames has to
    // get the same answer the rest of the library uses.
    use yukifile::store::vocab;

    let (library, _dir) = library();
    library
        .with_connection(|connection| {
            vocab::put_term(connection, "avatar", "kikyo", "桔梗").expect("term");
            vocab::put_alias(connection, "avatar", "Kikyou", "kikyo").expect("alias");
            Ok(())
        })
        .expect("setup");

    assert_eq!(
        term_resolve_in(&library, "avatar".into(), "Kikyou".into()).expect("resolve"),
        Some("kikyo".to_string())
    );
    assert_eq!(
        term_resolve_in(&library, "avatar".into(), "nobody".into()).expect("resolve"),
        None
    );
}

#[test]
fn a_vocabulary_lists_what_it_holds() {
    use yukifile::store::vocab;

    let (library, _dir) = library();
    library
        .with_connection(|connection| {
            vocab::put_term(connection, "avatar", "kikyo", "桔梗").expect("a");
            vocab::put_term(connection, "avatar", "selestia", "セレスティア").expect("b");
            vocab::put_term(connection, "author", "someone", "Someone").expect("c");
            Ok(())
        })
        .expect("setup");

    let terms = term_list_in(&library, "avatar".into()).expect("list");

    assert_eq!(terms.len(), 2, "another vocabulary leaked in");
    assert!(terms.iter().all(|t| t.vocab == "avatar"));
}

#[test]
fn an_archive_is_listed_without_being_unpacked() {
    let (library, dir) = library();
    dir.zip("outfit.zip", &[("readme.txt", b"hello"), ("skin.png", b"not really a png")]);

    let members = archive_list_in(&library, "outfit.zip".into()).expect("list");

    assert_eq!(members.len(), 2);
    assert!(members.iter().any(|m| m.path == "skin.png"));
    assert!(members.iter().all(|m| !m.escapes_root));
}

#[test]
fn a_file_that_is_not_an_archive_says_so() {
    // A large library has a RAR that cannot be opened at all. That is a fact
    // about the object, not a crash.
    let (library, dir) = library();
    dir.file("notes.txt", b"just text");

    assert!(matches!(
        archive_list_in(&library, "notes.txt".into()),
        Err(BridgeError::NotAnArchive(_))
    ));
}

#[test]
fn an_archive_outside_the_library_is_refused_by_the_command() {
    // confinement.rs proves Library::resolve refuses an escape. This proves
    // the command actually goes through resolve rather than opening the path
    // itself.
    //
    // The target has to exist, and be a real archive: a path that is merely
    // missing is refused for the wrong reason, and this test would then pass
    // against a command that never consulted the library at all.
    let (library, dir) = library();
    let outside = dir.path().parent().expect("parent").join("yukifile-outside.zip");
    {
        let file = fs::File::create(&outside).expect("create");
        let mut writer = zip::ZipWriter::new(file);
        writer
            .start_file("secret.txt", zip::write::SimpleFileOptions::default())
            .expect("entry");
        writer.write_all(b"not yours").expect("bytes");
        writer.finish().expect("finish");
    }

    let attempt = archive_list_in(&library, "../yukifile-outside.zip".into());
    let _ = fs::remove_file(&outside);

    assert!(
        matches!(attempt, Err(BridgeError::OutsideLibrary(_))),
        "a readable archive outside the library was listed: {attempt:?}"
    );
}

#[test]
fn hashing_agrees_with_the_core() {
    // A plugin finding duplicates has to agree with the scanner about what a
    // duplicate is, which it cannot do by hashing its own way.
    let (library, dir) = library();
    dir.file("a.bin", b"the same bytes");

    let through_command = hash_of_in(&library, "a.bin".into()).expect("hash");
    let directly = yukifile::commands::hash::of_path(&dir.path().join("a.bin")).expect("hash");

    assert_eq!(through_command, directly);
}

#[test]
fn hashing_outside_the_library_is_refused() {
    let (library, _dir) = library();

    assert!(matches!(
        hash_of_in(&library, "../../secrets".into()),
        Err(BridgeError::OutsideLibrary(_)) | Err(BridgeError::NotFound(_))
    ));
}

#[test]
fn history_comes_back_for_an_object() {
    use yukifile::store::history;

    let (library, _dir) = library();
    let id = object_with(&library, &[("title", "first")]);

    library
        .with_connection(|connection| {
            history::record_at(
                connection,
                &SystemClock,
                id,
                "title",
                Some("first"),
                Some("second"),
                None,
            )
            .expect("record");
            Ok(())
        })
        .expect("setup");

    let entries = history_of_in(&library, id).expect("history");

    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].field, "title");
    assert_eq!(entries[0].old.as_deref(), Some("first"));
    assert_eq!(entries[0].new.as_deref(), Some("second"));
}

#[test]
fn importing_writes_what_fits() {
    // The only command that changes anything, and until this test nothing had
    // ever run it.
    let (library, _dir) = library();

    let document = r#"{
        "version": 1,
        "objects": [
            { "paths": ["Clothing/outfit.zip"], "values": { "title": "Cinder Maid" } }
        ]
    }"#;

    let outcome =
        import_propose_in(&library, "test".into(), document.into()).expect("import");

    assert_eq!(outcome.objects_created, 1);
    assert!(outcome.written > 0);
    assert_eq!(outcome.pending, None, "nothing should need review yet");
}

#[test]
fn importing_the_same_document_twice_changes_nothing_the_second_time() {
    // Idempotence is what makes an import safe to retry after a failure.
    let (library, _dir) = library();
    let document = r#"{
        "version": 1,
        "objects": [
            { "paths": ["Clothing/outfit.zip"], "values": { "title": "Cinder Maid" } }
        ]
    }"#;

    let first = import_propose_in(&library, "test".into(), document.into()).expect("first");
    let second = import_propose_in(&library, "test".into(), document.into()).expect("second");

    assert_eq!(second.objects_created, 0, "a second object was invented");
    assert_eq!(second.written, 0);
    assert_eq!(second.unchanged, first.written);
}

#[test]
fn importing_over_an_existing_value_proposes_rather_than_overwrites() {
    // The failure change sets exist to prevent: a plugin quietly replacing a
    // decision a person made.
    let (library, _dir) = library();
    let first = r#"{"version":1,"objects":[{"paths":["a.zip"],"values":{"title":"mine"}}]}"#;
    let second = r#"{"version":1,"objects":[{"paths":["a.zip"],"values":{"title":"theirs"}}]}"#;

    import_propose_in(&library, "first".into(), first.into()).expect("first");
    let outcome = import_propose_in(&library, "second".into(), second.into()).expect("second");

    assert!(outcome.pending.is_some(), "an overwrite was applied without review");

    // And the value on disk is still the one the person had.
    let id = library
        .with_connection(|connection| {
            let store = Values::new();
            Ok(store
                .find_by_value(connection, "@import/key", "a.zip")
                .expect("find"))
        })
        .expect("lookup");
    if let Some(id) = id {
        let view = object_get_in(&library, id).expect("get");
        let title = view.values.iter().find(|v| v.path == "title").expect("title");
        assert_eq!(title.value, "mine", "the plugin's value was written anyway");
    }
}

#[test]
fn a_document_that_is_not_json_is_a_bad_request() {
    let (library, _dir) = library();

    assert!(matches!(
        import_propose_in(&library, "x".into(), "{ not json".into()),
        Err(BridgeError::BadRequest(_))
    ));
}

#[test]
fn a_failed_import_leaves_nothing_behind() {
    // Every write runs in one transaction. Half an import is a library
    // describing something that never existed.
    let (library, _dir) = library();

    let before = library
        .with_connection(|connection| {
            Ok(connection
                .query_row("SELECT count(*) FROM objects", [], |row| row.get::<_, i64>(0))?)
        })
        .expect("count");

    let _ = import_propose_in(&library, "x".into(), "{ not json".into());

    let after = library
        .with_connection(|connection| {
            Ok(connection
                .query_row("SELECT count(*) FROM objects", [], |row| row.get::<_, i64>(0))?)
        })
        .expect("count");

    assert_eq!(before, after);
}

/// A temporary directory that cleans up when dropped.
struct Dir(std::path::PathBuf);

impl Dir {
    fn new() -> Self {
        use std::sync::atomic::{AtomicU32, Ordering};
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir()
            .join(format!("yukifile-commands-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).expect("create");
        Self(path)
    }

    fn path(&self) -> &std::path::Path {
        &self.0
    }

    fn file(&self, name: &str, bytes: &[u8]) {
        fs::write(self.0.join(name), bytes).expect("write");
    }

    /// A real zip, so the archive command reads something the zip crate wrote
    /// rather than a fixture that only resembles one.
    fn zip(&self, name: &str, entries: &[(&str, &[u8])]) {
        let file = fs::File::create(self.0.join(name)).expect("create zip");
        let mut writer = zip::ZipWriter::new(file);
        for (path, bytes) in entries {
            writer
                .start_file(*path, zip::write::SimpleFileOptions::default())
                .expect("entry");
            writer.write_all(bytes).expect("bytes");
        }
        writer.finish().expect("finish");
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

// --- resolution ---------------------------------------------------------

/// A registry holding one plugin that shares the given fields.
fn registry_sharing(property: &str, shared: &[&str]) -> yukifile::plugin::registry::Registry {
    use yukifile::plugin::manifest::Manifest;
    use yukifile::plugin::registry::Registry;

    let json = format!(
        r#"{{"id":"example.{property}","contributes":{{"properties":["{property}"],
           "shared":[{}]}}}}"#,
        shared.iter().map(|f| format!("\"{f}\"")).collect::<Vec<_>>().join(",")
    );
    Registry::load(vec![Manifest::parse(&json).expect("manifest")]).expect("registry")
}

/// Mount a property instance at the given position.
fn mount(library: &Library, namespace: &str, instance: u32, position: i64) {
    library
        .with_connection(|connection| {
            connection.execute(
                "INSERT INTO mounts (namespace, instance, position) VALUES (?1, ?2, ?3)",
                rusqlite::params![namespace, instance, position],
            )?;
            Ok(())
        })
        .expect("mount");
}

#[test]
fn a_bare_field_resolves_with_no_plugins_at_all() {
    let (library, _dir) = library();
    let id = object_with(&library, &[("title", "BY LANTERN")]);

    let view = object_flat_in(&library, None, id).expect("flat");

    assert_eq!(view.shared["title"][0].value, "BY LANTERN");
    assert_eq!(view.shared["title"][0].from, None, "a bare field has no source");
}

#[test]
fn a_plugin_field_stays_private_until_a_manifest_shares_it() {
    // The safe reading of "no manifest has said otherwise". A field that
    // competed for a bare name by default would change values on objects the
    // user never touched, just by installing a plugin.
    let (library, _dir) = library();
    let id = object_with(&library, &[("booth#1/title", "shop name")]);
    mount(&library, "booth", 1, 0);

    let isolated = object_flat_in(&library, None, id).expect("flat");
    assert!(isolated.shared.is_empty(), "an undeclared field joined a bare name");
    assert_eq!(isolated.regions.len(), 1);
    assert_eq!(isolated.regions[0].fields["title"], "shop name");

    let shared = registry_sharing("booth", &["title"]);
    let joined = object_flat_in(&library, Some(&shared), id).expect("flat");
    assert_eq!(joined.shared["title"][0].value, "shop name");
    assert_eq!(joined.shared["title"][0].from.as_deref(), Some("booth#1"));
}

#[test]
fn a_bare_value_outranks_a_shop() {
    // Renaming a product locally must not be undone by the next fetch.
    let (library, _dir) = library();
    let id = object_with(&library, &[("title", "mine"), ("booth#1/title", "theirs")]);
    mount(&library, "booth", 1, 0);

    let view =
        object_flat_in(&library, Some(&registry_sharing("booth", &["title"])), id).expect("flat");

    let sources: Vec<&str> = view.shared["title"].iter().map(|s| s.value.as_str()).collect();
    assert_eq!(sources, ["mine", "theirs"], "the shop's title won");
}

#[test]
fn every_source_comes_back_attributed() {
    // A product on two shops has three titles and all three are true. The
    // page shows them attributed rather than picking one and discarding the
    // rest.
    use yukifile::plugin::manifest::Manifest;
    use yukifile::plugin::registry::Registry;

    let (library, _dir) = library();
    let id = object_with(
        &library,
        &[("booth#1/title", "from booth"), ("gumroad#1/title", "from gumroad")],
    );
    mount(&library, "booth", 1, 0);
    mount(&library, "gumroad", 1, 1);

    let registry = Registry::load(vec![
        Manifest::parse(
            r#"{"id":"e.booth","contributes":{"properties":["booth"],"shared":["title"]}}"#,
        )
        .expect("a"),
        Manifest::parse(
            r#"{"id":"e.gumroad","contributes":{"properties":["gumroad"],"shared":["title"]}}"#,
        )
        .expect("b"),
    ])
    .expect("registry");

    let view = object_flat_in(&library, Some(&registry), id).expect("flat");

    let from: Vec<Option<&str>> =
        view.shared["title"].iter().map(|s| s.from.as_deref()).collect();
    assert_eq!(from, [Some("booth#1"), Some("gumroad#1")], "mount order was not followed");
}

#[test]
fn a_region_carries_the_fields_its_plugin_keeps_to_itself() {
    // booth#1/item_id is Booth's own. It belongs in Booth's region, not in a
    // bare name nobody declared.
    let (library, _dir) = library();
    let id = object_with(
        &library,
        &[("booth#1/title", "shop name"), ("booth#1/item_id", "9000001")],
    );
    mount(&library, "booth", 1, 0);

    let view =
        object_flat_in(&library, Some(&registry_sharing("booth", &["title"])), id).expect("flat");

    assert_eq!(view.shared["title"][0].value, "shop name");
    assert_eq!(view.regions[0].fields["item_id"], "9000001");
    assert!(!view.regions[0].fields.contains_key("title"), "a shared field stayed private too");
}

#[test]
fn a_value_under_an_unmounted_property_is_not_reported_as_a_problem() {
    // An object may carry values written by a plugin that is not installed;
    // they wait in storage until it is. A permanent warning on a healthy
    // object is a warning nobody reads.
    let (library, _dir) = library();
    let id = object_with(&library, &[("title", "fine"), ("vrchat#1/category", "clothing")]);

    let view = object_flat_in(&library, None, id).expect("flat");

    assert!(view.skipped.is_empty(), "an uninstalled plugin's values were flagged");
    assert_eq!(view.shared["title"][0].value, "fine");
}

#[test]
fn an_object_with_nothing_resolves_to_an_empty_view() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    let view = object_flat_in(&library, None, id).expect("flat");

    assert!(view.shared.is_empty());
    assert!(view.regions.is_empty());
    assert_eq!(view.id, id);
}

#[test]
fn resolving_an_object_that_is_not_there_says_so() {
    let (library, _dir) = library();

    assert!(matches!(
        object_flat_in(&library, None, 99_999),
        Err(BridgeError::NoSuchObject(_))
    ));
}

#[test]
fn regions_come_back_in_a_stable_order() {
    // Two reads of one object have to agree, or a diff of two pages means
    // nothing. A HashMap iteration order would not.
    let (library, _dir) = library();
    let id = object_with(
        &library,
        &[("zeta#1/a", "1"), ("alpha#1/b", "2"), ("mid#1/c", "3")],
    );
    for (i, name) in ["zeta", "alpha", "mid"].iter().enumerate() {
        mount(&library, name, 1, i as i64);
    }

    let first = object_flat_in(&library, None, id).expect("a");
    let second = object_flat_in(&library, None, id).expect("b");

    let names: Vec<&str> = first.regions.iter().map(|r| r.property.as_str()).collect();
    assert_eq!(names, ["alpha", "mid", "zeta"]);
    assert_eq!(first.regions, second.regions);
}

// --- browsing -----------------------------------------------------------

#[test]
fn object_ids_come_back_lowest_first() {
    // Ids carry a timestamp and entropy rather than a counter, so creation
    // order is not id order. Sorting the expectation is the honest test:
    // what the command promises is an ordering, not the order they arrived.
    let (library, _dir) = library();
    let mut ids: Vec<i64> = (0..5).map(|_| object_with(&library, &[])).collect();
    ids.sort();

    let page = object_ids_in(&library, None, 100).expect("ids");

    assert_eq!(page.ids, ids);
    assert_eq!(page.total, 5);
}

#[test]
fn a_page_stops_at_its_limit_and_says_how_many_there_are() {
    // A grid draws forty of 1518. Knowing the total is what lets it say
    // whether there is more without asking for all of it.
    let (library, _dir) = library();
    for _ in 0..10 {
        object_with(&library, &[]);
    }

    let page = object_ids_in(&library, None, 3).expect("ids");

    assert_eq!(page.ids.len(), 3);
    assert_eq!(page.total, 10);
}

#[test]
fn paging_by_cursor_walks_the_whole_library_once() {
    // Every object exactly once, no repeats and nothing skipped. A page
    // number would drift as objects are added; the last id seen does not.
    let (library, _dir) = library();
    let mut all: Vec<i64> = (0..7).map(|_| object_with(&library, &[])).collect();
    all.sort();

    let mut seen = Vec::new();
    let mut after = None;
    loop {
        let page = object_ids_in(&library, after, 2).expect("ids");
        if page.ids.is_empty() {
            break;
        }
        after = page.ids.last().copied();
        seen.extend(page.ids);
    }

    assert_eq!(seen, all);
}

#[test]
fn a_limit_of_zero_still_returns_something() {
    // Clamped rather than honoured: a caller asking for nothing is asking by
    // mistake, and an empty page reads as "the library is empty".
    let (library, _dir) = library();
    object_with(&library, &[]);

    assert_eq!(object_ids_in(&library, None, 0).expect("ids").ids.len(), 1);
}

#[test]
fn an_enormous_limit_is_capped() {
    // The store may read what it likes; a plugin may not ask for the whole
    // library in one call.
    let (library, _dir) = library();
    for _ in 0..3 {
        object_with(&library, &[]);
    }

    let page = object_ids_in(&library, None, u32::MAX).expect("ids");

    assert_eq!(page.ids.len(), 3, "the cap should not lose real rows");
}

#[test]
fn an_empty_library_pages_to_nothing() {
    let (library, _dir) = library();

    let page = object_ids_in(&library, None, 40).expect("ids");

    assert!(page.ids.is_empty());
    assert_eq!(page.total, 0);
}

#[test]
fn the_manifests_cross_the_boundary() {
    // Slot arbitration runs in the frontend and cannot read plugins/ itself.
    let registry = registry_sharing("booth", &["title"]);

    let listed = plugin_list_in(Some(&registry));

    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].contributes.shared, ["title"]);
}

#[test]
fn no_registry_means_no_plugins_rather_than_an_error() {
    assert!(plugin_list_in(None).is_empty());
}

#[test]
fn mount_order_comes_back_in_position_order() {
    // Slot ordering is mount order. If this came back sorted by name instead,
    // panels would be drawn in an order the library never chose.
    let (library, _dir) = library();
    mount(&library, "gumroad", 1, 0);
    mount(&library, "booth", 1, 1);

    let order = mount_order_in(&library).expect("order");

    assert_eq!(
        order.iter().map(|m| m.namespace.as_str()).collect::<Vec<_>>(),
        ["gumroad", "booth"]
    );
}

#[test]
fn a_library_mounting_nothing_has_an_empty_order() {
    let (library, _dir) = library();

    assert!(mount_order_in(&library).expect("order").is_empty());
}

// --- scanning -----------------------------------------------------------

#[test]
fn scanning_finds_what_is_on_disk() {
    // The command that makes the application usable: without it a library
    // has no way to learn about anything.
    let (library, dir) = library();
    dir.file("a.txt", b"one");
    dir.file("b.txt", b"two");

    let scanned = library_scan_in(&library, None).expect("scan");

    assert_eq!(scanned.added, 2);
    assert_eq!(scanned.objects_created, 2);
}

#[test]
fn a_scanned_object_can_be_read_back_through_the_page() {
    // End to end: scan writes it, object.ids finds it, object.flat resolves
    // it. Each of those was tested alone; this is the first time they are
    // asked to agree.
    let (library, dir) = library();
    dir.file("outfit.zip", b"not really a zip");

    library_scan_in(&library, None).expect("scan");

    let page = object_ids_in(&library, None, 40).expect("ids");
    assert_eq!(page.total, 1);

    let view = object_flat_in(&library, None, page.ids[0]).expect("flat");

    // Where it sits is what a scan knows. It records no values -- the
    // property is a fact about the entry, not a field with a value -- so
    // locations is what proves the object came back whole.
    assert_eq!(view.locations.len(), 1);
    assert_eq!(view.locations[0].path, "outfit.zip");
    assert_eq!(view.locations[0].kind, "file");
}

#[test]
fn scanning_twice_does_not_duplicate_anything() {
    // The property that makes the button safe to press twice.
    let (library, dir) = library();
    dir.file("a.txt", b"one");

    library_scan_in(&library, None).expect("first");
    let second = library_scan_in(&library, None).expect("second");

    assert_eq!(second.added, 0);
    assert_eq!(second.objects_created, 0);
    assert_eq!(object_ids_in(&library, None, 40).expect("ids").total, 1);
}

#[test]
fn a_plugins_file_type_reaches_a_scanned_object() {
    // The core holds the matching and none of the extensions. This is a
    // manifest's rule reaching an object without the core knowing the plugin.
    use yukifile::plugin::manifest::Manifest;
    use yukifile::plugin::registry::Registry;

    let (library, dir) = library();
    dir.file("outfit.zip", b"not really a zip");

    let registry = Registry::load(vec![Manifest::parse(
        r#"{"id":"example.archive","contributes":{"properties":["archive"],
           "file_types":{"zip":["archive"]}}}"#,
    )
    .expect("manifest")])
    .expect("registry");

    library_scan_in(&library, Some(&registry)).expect("scan");

    // The rule reaching the library is what mounting shows: the property is
    // now one the library ranks, so anything later written under `archive#1`
    // resolves instead of being dropped.
    let mounted: Vec<String> = library
        .with_connection(|connection| {
            Ok(yukifile::store::values::mount_order(connection)?
                .into_iter()
                .map(|row| row.namespace)
                .collect())
        })
        .expect("order");

    assert!(
        mounted.contains(&"archive".to_string()),
        "the plugin's rule did not reach the library: {mounted:?}"
    );
}

#[test]
fn a_scan_does_not_record_the_librarys_own_data() {
    // .yukifile/library.db sits inside the root by design. Recording it would
    // make the database an object in the library it describes.
    let (library, dir) = library();
    std::fs::create_dir_all(dir.path().join(".yukifile")).expect("mkdir");
    std::fs::write(dir.path().join(".yukifile").join("library.db"), b"x").expect("write");
    dir.file("a.txt", b"one");

    let scanned = library_scan_in(&library, None).expect("scan");

    assert_eq!(scanned.added, 1, "the library scanned its own data");
}

// --- ids across the boundary --------------------------------------------

#[test]
fn an_object_id_survives_json() {
    // Ids are 62 bits and a JavaScript number holds 53. Serialised as a
    // number, 3750587936530965241 arrives as 3750587936530965000 and every
    // lookup with it fails -- which is what "no such object" meant the first
    // time the window opened.
    let (library, dir) = library();
    dir.file("a.txt", b"one");
    library_scan_in(&library, None).expect("scan");

    let page = object_ids_in(&library, None, 1).expect("ids");
    let id = page.ids[0];
    assert!(
        id > (1_i64 << 53),
        "this test proves nothing unless the id is past the safe range: {id}"
    );

    let json = serde_json::to_string(&page).expect("serialise");
    assert!(
        json.contains(&format!("\"{id}\"")),
        "the id was not sent as a string: {json}"
    );

    let view = object_flat_in(&library, None, id).expect("flat");
    let view_json = serde_json::to_value(&view).expect("serialise");
    assert_eq!(view_json["id"], serde_json::Value::String(id.to_string()));
}

#[test]
fn a_string_id_is_read_back_exactly() {
    // The round trip that matters: what crosses out has to come back in
    // naming the same object.
    let (library, dir) = library();
    dir.file("a.txt", b"one");
    library_scan_in(&library, None).expect("scan");

    let id = object_ids_in(&library, None, 1).expect("ids").ids[0];
    let text = id.to_string();

    assert_eq!(text.parse::<i64>().expect("parse"), id);
    assert!(object_flat_in(&library, None, text.parse().expect("parse")).is_ok());
}

// --- listing ------------------------------------------------------------

#[test]
fn a_summary_names_an_object_by_its_filename() {
    // Most objects have no title: a scan records where things are before
    // anybody names them, so the filename is the common case rather than a
    // fallback.
    let (library, dir) = library();
    dir.file("outfit.zip", b"not really a zip");
    library_scan_in(&library, None).expect("scan");

    let ids = object_ids_in(&library, None, 40).expect("ids").ids;
    let summaries = object_summaries_in(&library, ids).expect("summaries");

    assert_eq!(summaries.len(), 1);
    assert_eq!(summaries[0].name.as_deref(), Some("outfit.zip"));
    assert_eq!(summaries[0].path.as_deref(), Some("outfit.zip"));
    assert_eq!(summaries[0].kind.as_deref(), Some("file"));
}

#[test]
fn a_title_wins_over_the_filename() {
    let (library, _dir) = library();
    let id = object_with(&library, &[("title", "Cinder Maid")]);

    let summaries = object_summaries_in(&library, vec![id]).expect("summaries");

    assert_eq!(summaries[0].name.as_deref(), Some("Cinder Maid"));
}

#[test]
fn a_grouping_has_no_name_and_no_path() {
    // An object with no location and no title genuinely has no name until
    // somebody gives it one. Inventing one would be worse than saying so.
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    let summaries = object_summaries_in(&library, vec![id]).expect("summaries");

    assert_eq!(summaries[0].name, None);
    assert_eq!(summaries[0].path, None);
}

#[test]
fn summaries_come_back_in_the_order_asked_for() {
    // A list draws rows in the order it asked for them. Returning database
    // order would scramble a page the caller had already sorted.
    let (library, _dir) = library();
    let first = object_with(&library, &[("title", "one")]);
    let second = object_with(&library, &[("title", "two")]);

    let summaries = object_summaries_in(&library, vec![second, first]).expect("summaries");

    assert_eq!(
        summaries.iter().map(|s| s.name.as_deref()).collect::<Vec<_>>(),
        [Some("two"), Some("one")]
    );
}

#[test]
fn an_object_spanning_two_paths_shows_one_in_a_list() {
    // Both belong on its own page; one belongs in a list, where one name per
    // row is the whole point.
    let (library, _dir) = library();
    let id = object_with(&library, &[]);
    library
        .with_connection(|connection| {
            use yukifile::scan::walk::Kind;
            yukifile::store::paths::record(
                connection, id, "Outfit", Kind::Folder, None, None, None,
            )?;
            yukifile::store::paths::record(
                connection, id, "Outfit.zip", Kind::File, Some(9), None, None,
            )?;
            Ok(())
        })
        .expect("record");

    let summaries = object_summaries_in(&library, vec![id]).expect("summaries");

    assert_eq!(summaries.len(), 1);
    assert_eq!(summaries[0].path.as_deref(), Some("Outfit"));
}

#[test]
fn asking_for_nothing_returns_nothing() {
    let (library, _dir) = library();

    assert!(object_summaries_in(&library, vec![]).expect("summaries").is_empty());
}

#[test]
fn a_page_of_summaries_is_one_pass_over_the_paths_table() {
    // The reason this command exists: 441 objects should not be 441 reads.
    // Asking for many and getting them all back is what proves the batch
    // query works rather than silently returning only the first.
    let (library, dir) = library();
    for i in 0..25 {
        dir.file(&format!("f{i}.txt"), b"x");
    }
    library_scan_in(&library, None).expect("scan");

    let ids = object_ids_in(&library, None, 100).expect("ids").ids;
    let summaries = object_summaries_in(&library, ids.clone()).expect("summaries");

    assert_eq!(summaries.len(), 25);
    assert!(
        summaries.iter().all(|s| s.name.is_some()),
        "some rows came back without a name"
    );
}

// --- viewing ------------------------------------------------------------

#[test]
fn an_asset_url_encodes_what_a_filename_may_hold() {
    // Library paths hold spaces, `#` and `?`. A `#` left raw truncates the
    // URL at the fragment, so the viewer asks for a file whose name stops
    // early -- and gets a 404 that reads like a missing file.
    use yukifile::bridge::commands::asset_url;

    let url = asset_url(std::path::Path::new("/lib/Cinder Maid #2.pdf"));

    assert!(!url.contains(' '), "a space survived: {url}");
    assert!(!url.contains('#'), "a fragment marker survived: {url}");
}

#[test]
fn an_asset_url_points_at_where_the_protocol_answers() {
    // A custom scheme on Windows is served over `http://<name>.localhost`;
    // elsewhere the scheme itself is registered. Asking for the wrong one
    // fails at the connection rather than with a status, so the viewer
    // reports a response of 0 and nothing says which half is wrong.
    use yukifile::bridge::commands::asset_url;

    let url = asset_url(std::path::Path::new("/lib/a.pdf"));

    if cfg!(windows) {
        assert!(url.starts_with("http://asset.localhost/"), "{url}");
    } else {
        assert!(url.starts_with("asset://localhost/"), "{url}");
    }
}

#[test]
fn an_asset_url_keeps_its_separators() {
    // Encoding the slashes too would turn a path into one long filename.
    use yukifile::bridge::commands::asset_url;

    let url = asset_url(std::path::Path::new("/lib/Clothing/outfit.pdf"));

    assert!(url.contains("/lib/Clothing/outfit.pdf"), "{url}");
}

#[test]
fn a_non_ascii_filename_is_encoded_rather_than_dropped() {
    // A large library is bilingual: 桔梗 and マヌカ are ordinary names.
    use yukifile::bridge::commands::asset_url;

    let url = asset_url(std::path::Path::new("/lib/桔梗.pdf"));

    assert!(url.is_ascii(), "the URL is not transmissible: {url}");
    assert!(url.contains("%"), "nothing was encoded: {url}");
}

#[cfg(windows)]
#[test]
fn an_asset_url_drops_the_extended_length_prefix() {
    // `canonicalize` returns `\\?\E:\...` on Windows, and every path
    // reaching here has been through it. Encoding the prefix along with the
    // rest gives a URL nothing serves, which is what the tests above missed
    // by using paths no Windows canonicalize would ever produce.
    use yukifile::bridge::commands::asset_url;

    let url = asset_url(std::path::Path::new(r"\\?\E:\lib\a.pdf"));

    assert!(url.ends_with("E%3A%5Clib%5Ca.pdf"), "{url}");
    assert!(!url.contains("%3F"), "the prefix survived: {url}");
}

#[cfg(windows)]
#[test]
fn a_network_path_keeps_both_leading_separators() {
    // `\\?\UNC\server\share` is `\\server\share`, not
    // `server\share`: dropping the whole prefix would turn a network
    // path into a relative one.
    use yukifile::bridge::commands::asset_url;

    let url = asset_url(std::path::Path::new(r"\\?\UNC\srv\share\a.pdf"));

    assert!(url.ends_with("%5C%5Csrv%5Cshare%5Ca.pdf"), "{url}");
}

// --- hierarchy ----------------------------------------------------------

/// Record that one object contains another.
fn contains(library: &Library, parent: i64, child: i64) {
    library
        .with_connection(|connection| {
            yukifile::store::edges::add(
                connection,
                parent,
                "contains",
                &yukifile::store::edges::Target::Object(child),
            )?;
            Ok(())
        })
        .expect("edge");
}

#[test]
fn a_list_shows_only_what_nothing_contains() {
    // The answer to "441 rows, how does anybody organise this". Most of a
    // library is inside something, and the top of the tree is a handful.
    let (library, _dir) = library();
    let folder = object_with(&library, &[("title", "Clothing")]);
    let inside = object_with(&library, &[("title", "outfit.zip")]);
    let loose = object_with(&library, &[("title", "thesis.pdf")]);
    contains(&library, folder, inside);

    let page = object_ids_in(&library, None, 40).expect("ids");

    assert_eq!(page.total, 2, "a contained object was counted as top level");
    assert!(page.ids.contains(&folder));
    assert!(page.ids.contains(&loose));
    assert!(!page.ids.contains(&inside), "a contained object was listed at the top");
}

#[test]
fn opening_a_folder_lists_what_it_holds() {
    let (library, _dir) = library();
    let folder = object_with(&library, &[("title", "Clothing")]);
    let first = object_with(&library, &[("title", "a.zip")]);
    let second = object_with(&library, &[("title", "b.zip")]);
    contains(&library, folder, first);
    contains(&library, folder, second);

    let page = object_ids_scoped(&library, None, 40, Some(folder)).expect("ids");

    assert_eq!(page.ids.len(), 2);
    assert_eq!(page.total, 2);
}

#[test]
fn a_library_with_no_hierarchy_is_all_top_level() {
    // A plugin that builds no contains edges gets a flat library, which is
    // the right answer for one. The filter follows the edges rather than
    // imposing a shape.
    let (library, _dir) = library();
    for _ in 0..3 {
        object_with(&library, &[]);
    }

    assert_eq!(object_ids_in(&library, None, 40).expect("ids").total, 3);
}

#[test]
fn an_empty_folder_holds_nothing_without_failing() {
    let (library, _dir) = library();
    let folder = object_with(&library, &[]);

    let page = object_ids_scoped(&library, None, 40, Some(folder)).expect("ids");

    assert!(page.ids.is_empty());
    assert_eq!(page.total, 0);
}

#[test]
fn nesting_two_deep_still_shows_one_top() {
    // A grandchild is contained by its parent, so it is not top level either.
    let (library, _dir) = library();
    let top = object_with(&library, &[]);
    let middle = object_with(&library, &[]);
    let bottom = object_with(&library, &[]);
    contains(&library, top, middle);
    contains(&library, middle, bottom);

    assert_eq!(object_ids_in(&library, None, 40).expect("ids").total, 1);
}

// --- carrying a property by decision ------------------------------------

/// An object that carries the named properties by decision, with the library
/// mounting each. Values are optional: the point of this table is the object
/// that has none.
fn object_carrying(library: &Library, properties: &[&str], values: &[(&str, &str)]) -> i64 {
    library
        .with_connection(|connection| {
            let mut store = Values::new();
            let id = store.create_object(connection).expect("create");
            for (path, value) in values {
                store.set(connection, id, path, value).expect("set");
            }
            for property in properties {
                yukifile::store::carried::attach(connection, id, property, 1).expect("attach");
                yukifile::store::values::mount(connection, property, 1).expect("mount");
            }
            Ok(id)
        })
        .expect("build object")
}

#[test]
fn a_property_chosen_and_left_blank_is_still_carried() {
    // The defect this table was built for. Someone picks "VRChat" in the
    // picker, is shown its form, fills nothing in, and confirms. Deriving
    // carried properties from stored values alone loses that: no panel, no
    // viewer, no region, and nothing saying the choice was dropped.
    let (library, _dir) = library();
    let id = object_carrying(&library, &["vrchat"], &[]);

    let view = object_flat_in(&library, None, id).expect("flat");

    assert!(
        view.carries.contains(&"vrchat#1".to_string()),
        "the choice evaporated: {:?}",
        view.carries
    );
}

#[test]
fn several_chosen_properties_are_all_carried() {
    // An object is what its properties say, plural. A PDF can be a paper and
    // a VRChat asset, and picking both has to keep both.
    let (library, _dir) = library();
    let id = object_carrying(&library, &["paper", "vrchat"], &[]);

    let view = object_flat_in(&library, None, id).expect("flat");

    assert!(view.carries.contains(&"paper#1".to_string()), "{:?}", view.carries);
    assert!(view.carries.contains(&"vrchat#1".to_string()), "{:?}", view.carries);
}

#[test]
fn a_property_with_values_is_carried_once_not_twice() {
    // Two sources now report the same property. A set collapses them; a list
    // would draw the region twice.
    let (library, _dir) = library();
    let id = object_carrying(&library, &["paper"], &[("paper#1/doi", "10.1000/x")]);

    let view = object_flat_in(&library, None, id).expect("flat");
    let papers = view.carries.iter().filter(|c| c.starts_with("paper")).count();

    assert_eq!(papers, 1, "carried twice: {:?}", view.carries);
}

#[test]
fn detaching_a_property_stops_it_being_carried() {
    // Undoing a mis-click has to actually undo it, values or not.
    let (library, _dir) = library();
    let id = object_carrying(&library, &["vrchat"], &[]);

    library
        .with_connection(|connection| {
            yukifile::store::carried::detach(connection, id, "vrchat", 1).expect("detach");
            Ok(())
        })
        .expect("detach");

    let view = object_flat_in(&library, None, id).expect("flat");

    assert!(!view.carries.contains(&"vrchat#1".to_string()));
}

// --- making and unmaking objects ----------------------------------------

use yukifile::bridge::objects::{object_create_in, object_forget_in, NewObject, PathAt};

/// A location the caller names, with the kind they say it is.
fn at(path: &str, kind: &str) -> PathAt {
    PathAt { path: path.into(), kind: kind.into() }
}

/// One property's fields, as `NewObject::values` wants them.
fn under(property: &str, fields: &[(&str, &str)]) -> BTreeMap<String, BTreeMap<String, String>> {
    let inner = fields
        .iter()
        .map(|(field, value)| ((*field).to_string(), (*value).to_string()))
        .collect();
    [(property.to_string(), inner)].into_iter().collect()
}

/// The id `object_create_in` returned, parsed back for the read side.
fn created(library: &Library, new: NewObject) -> i64 {
    object_create_in(library, new).expect("create").parse().expect("id")
}

#[test]
fn one_path_makes_an_object_with_one_location() {
    let (library, dir) = library();
    std::fs::create_dir_all(dir.path().join("Clothing")).expect("mkdir");

    let id = created(
        &library,
        NewObject { paths: vec![at("Clothing", "folder")], ..Default::default() },
    );

    let view = object_flat_in(&library, None, id).expect("flat");
    assert_eq!(view.locations.len(), 1);
    assert_eq!(view.locations[0].path, "Clothing");
}

#[test]
fn two_paths_make_one_object_with_two_locations() {
    // The 43 products in a large library that exist as a folder and the zip
    // it came from. One thing, two places, and the model says so.
    let (library, dir) = library();
    std::fs::create_dir_all(dir.path().join("Outfit")).expect("mkdir");
    std::fs::write(dir.path().join("Outfit.zip"), b"z").expect("write");

    let id = created(
        &library,
        NewObject {
            paths: vec![at("Outfit", "folder"), at("Outfit.zip", "file")],
            ..Default::default()
        },
    );

    let view = object_flat_in(&library, None, id).expect("flat");
    assert_eq!(view.locations.len(), 2);
}

#[test]
fn no_path_makes_a_grouping() {
    // A collection or a series. It has no location and that is not an error.
    let (library, _dir) = library();

    let id = created(
        &library,
        NewObject { properties: vec!["collection".into()], ..Default::default() },
    );

    let view = object_flat_in(&library, None, id).expect("flat");
    assert!(view.locations.is_empty());
    assert!(view.carries.contains(&"collection#1".to_string()));
}

#[test]
fn several_properties_are_all_carried() {
    // An object is what its properties say, plural. A PDF can be a paper and
    // a VRChat asset at once.
    let (library, _dir) = library();

    let id = created(
        &library,
        NewObject {
            properties: vec!["paper".into(), "vrchat".into()],
            ..Default::default()
        },
    );

    let view = object_flat_in(&library, None, id).expect("flat");
    assert!(view.carries.contains(&"paper#1".to_string()), "{:?}", view.carries);
    assert!(view.carries.contains(&"vrchat#1".to_string()), "{:?}", view.carries);
}

#[test]
fn a_property_chosen_with_an_empty_form_is_still_carried() {
    // Somebody picks two types, fills one form, confirms. The unfilled one is
    // still a decision they made.
    let (library, _dir) = library();

    let id = created(
        &library,
        NewObject {
            properties: vec!["paper".into(), "vrchat".into()],
            values: under("paper", &[("doi", "10.1000/x")]),
            ..Default::default()
        },
    );

    let view = object_flat_in(&library, None, id).expect("flat");
    assert!(view.carries.contains(&"vrchat#1".to_string()), "{:?}", view.carries);
}

#[test]
fn values_are_written_under_the_property_that_owns_them() {
    // The form hands over a bare `doi`; the core spells `paper#1/doi`. A flat
    // map would put that spelling in the caller's hands, and a bare field
    // would land in the shared space.
    let (library, _dir) = library();

    let id = created(
        &library,
        NewObject {
            properties: vec!["paper".into()],
            values: under("paper", &[("doi", "10.1000/x")]),
            ..Default::default()
        },
    );

    let region = object_flat_in(&library, None, id)
        .expect("flat")
        .regions
        .into_iter()
        .find(|region| region.property == "paper")
        .expect("region");
    assert_eq!(region.fields.get("doi").map(String::as_str), Some("10.1000/x"));
}

#[test]
fn a_shared_field_stays_bare() {
    let (library, _dir) = library();

    let id = created(
        &library,
        NewObject {
            shared: [("title".to_string(), "A paper".to_string())].into_iter().collect(),
            ..Default::default()
        },
    );

    let view = object_flat_in(&library, None, id).expect("flat");
    assert_eq!(
        view.shared.get("title").map(|sources| sources[0].value.as_str()),
        Some("A paper")
    );
}

#[test]
fn values_for_a_property_the_object_was_not_given_are_refused() {
    // Writing under a property nobody chose would leave values nothing draws.
    let (library, _dir) = library();

    let refused = object_create_in(
        &library,
        NewObject {
            properties: vec!["paper".into()],
            values: under("vrchat", &[("avatar", "manuka")]),
            ..Default::default()
        },
    );

    assert!(matches!(refused, Err(BridgeError::BadRequest(_))), "{refused:?}");
}

#[test]
fn a_path_another_object_holds_is_refused_by_name() {
    // Path-to-object is one-to-one. The raw failure is `UNIQUE constraint
    // failed: object_paths.path`, which tells somebody adding a folder that
    // the database is broken.
    let (library, dir) = library();
    std::fs::create_dir_all(dir.path().join("Clothing")).expect("mkdir");
    created(
        &library,
        NewObject { paths: vec![at("Clothing", "folder")], ..Default::default() },
    );

    let refused = object_create_in(
        &library,
        NewObject { paths: vec![at("Clothing", "folder")], ..Default::default() },
    );

    assert!(matches!(refused, Err(BridgeError::PathTaken(_))), "{refused:?}");
}

#[test]
fn a_path_outside_the_library_is_refused() {
    // Something that really is there, and really is outside. A name that does
    // not exist comes back as missing instead, which would pass a laxer
    // assertion while testing nothing about confinement.
    let (library, dir) = library();
    let outside = dir.path().parent().expect("parent").join("yukifile-outside-probe");
    fs::create_dir_all(&outside).expect("mkdir");

    let refused = object_create_in(
        &library,
        NewObject {
            paths: vec![at("../yukifile-outside-probe", "folder")],
            ..Default::default()
        },
    );
    let _ = fs::remove_dir_all(&outside);

    assert!(matches!(refused, Err(BridgeError::OutsideLibrary(_))), "{refused:?}");
}

#[test]
fn a_path_that_is_not_on_disk_is_refused() {
    // Adding a folder means looking at one. An import may describe a library
    // about to be copied in; a person clicking "add" is looking at the thing.
    let (library, _dir) = library();

    let refused = object_create_in(
        &library,
        NewObject { paths: vec![at("never-existed", "folder")], ..Default::default() },
    );

    assert!(matches!(refused, Err(BridgeError::NotFound(_))), "{refused:?}");
}

#[test]
fn a_kind_that_is_not_one_is_refused() {
    let (library, _dir) = library();

    let refused = object_create_in(
        &library,
        NewObject { paths: vec![at("thing", "sausage")], ..Default::default() },
    );

    assert!(matches!(refused, Err(BridgeError::BadRequest(_))), "{refused:?}");
}

#[test]
fn a_reserved_property_is_refused() {
    // `carried::attach` refuses it; this checks the refusal reaches the caller
    // rather than being swallowed into a storage error.
    let (library, _dir) = library();

    let refused = object_create_in(
        &library,
        NewObject { properties: vec!["fs".into()], ..Default::default() },
    );

    assert!(matches!(refused, Err(BridgeError::BadRequest(_))), "{refused:?}");
}

#[test]
fn a_refused_create_leaves_nothing_behind() {
    // One transaction. A half-made object -- properties attached, values
    // missing -- is worse than none, because nothing says which half ran.
    let (library, _dir) = library();
    let before = library
        .with_connection(|c| Ok(yukifile::store::values::object_count(c)?))
        .expect("count");

    let _ = object_create_in(
        &library,
        NewObject {
            properties: vec!["paper".into()],
            values: under("vrchat", &[("avatar", "manuka")]),
            ..Default::default()
        },
    );

    let after = library
        .with_connection(|c| Ok(yukifile::store::values::object_count(c)?))
        .expect("count");
    assert_eq!(before, after, "a refused create left an object behind");
}

#[test]
fn choosing_a_property_mounts_it() {
    // Nothing draws a region for an unmounted property, so the first object to
    // be a paper has to mount `paper` or its own form's values never show.
    let (library, _dir) = library();

    created(
        &library,
        NewObject { properties: vec!["paper".into()], ..Default::default() },
    );

    let mounted = mount_order_in(&library).expect("mounts");
    assert!(mounted.iter().any(|mount| mount.namespace == "paper"), "{mounted:?}");
}

#[test]
fn forgetting_an_object_removes_it() {
    let (library, _dir) = library();
    let id = created(
        &library,
        NewObject {
            properties: vec!["paper".into()],
            shared: [("title".to_string(), "x".to_string())].into_iter().collect(),
            ..Default::default()
        },
    );

    object_forget_in(&library, id).expect("forget");

    assert!(matches!(
        object_flat_in(&library, None, id),
        Err(BridgeError::NoSuchObject(_))
    ));
}

#[test]
fn forgetting_frees_the_path_it_held() {
    // Undoing a mis-click has to let you add the thing again properly.
    let (library, dir) = library();
    std::fs::create_dir_all(dir.path().join("Clothing")).expect("mkdir");
    let id = created(
        &library,
        NewObject { paths: vec![at("Clothing", "folder")], ..Default::default() },
    );

    object_forget_in(&library, id).expect("forget");

    object_create_in(
        &library,
        NewObject { paths: vec![at("Clothing", "folder")], ..Default::default() },
    )
    .expect("the path was still held");
}

#[test]
fn forgetting_something_that_is_not_there_says_so() {
    let (library, _dir) = library();

    assert!(matches!(
        object_forget_in(&library, 404),
        Err(BridgeError::NoSuchObject(_))
    ));
}

#[test]
fn choosing_one_property_twice_is_refused() {
    let (library, _dir) = library();

    let refused = object_create_in(
        &library,
        NewObject {
            properties: vec!["paper".into(), "paper".into()],
            ..Default::default()
        },
    );

    assert!(matches!(refused, Err(BridgeError::BadRequest(_))), "{refused:?}");
}

#[test]
fn a_property_name_that_is_not_one_is_refused() {
    // `paper#1` with instance 1 spells `paper#1#1`, which parses as nothing.
    // Stored, it would sit in `carries` drawing no region and appearing in no
    // skip list -- that list is built from values, and a property chosen with
    // an empty form has none.
    let (library, _dir) = library();

    for bad in ["paper#1", "paper/doi", "a b", "   "] {
        let refused = object_create_in(
            &library,
            NewObject { properties: vec![bad.into()], ..Default::default() },
        );
        assert!(
            matches!(refused, Err(BridgeError::BadRequest(_))),
            "{bad:?} was accepted: {refused:?}"
        );
    }
}

#[test]
fn a_dotted_property_is_an_ordinary_name() {
    // `vrchat.booth` is a sub-type. Refusing it would break the one way the
    // model has of nesting a property under another.
    let (library, _dir) = library();

    let id = created(
        &library,
        NewObject { properties: vec!["vrchat.booth".into()], ..Default::default() },
    );

    let view = object_flat_in(&library, None, id).expect("flat");
    assert!(view.carries.contains(&"vrchat.booth#1".to_string()), "{:?}", view.carries);
}

// --- path.list ----------------------------------------------------------

#[test]
fn every_recorded_path_is_listed_with_its_object() {
    // What a disk browser lines a listing up against. Both the path and the
    // object matter: the path says the row is recorded, the object is what to
    // open instead of offering to add it again.
    let (library, dir) = library();
    fs::create_dir_all(dir.path().join("Clothing")).expect("mkdir");
    fs::write(dir.path().join("Clothing").join("outfit.zip"), b"z").expect("write");

    let folder = created(
        &library,
        NewObject { paths: vec![at("Clothing", "folder")], ..Default::default() },
    );
    let file = created(
        &library,
        NewObject { paths: vec![at("Clothing/outfit.zip", "file")], ..Default::default() },
    );

    let listed = path_list_in(&library).expect("list");
    let pairs: Vec<(&str, i64)> = listed.iter().map(|p| (p.path.as_str(), p.object)).collect();

    assert_eq!(pairs, [("Clothing", folder), ("Clothing/outfit.zip", file)]);
}

#[test]
fn an_object_spanning_two_paths_is_listed_at_both() {
    // The browser shows both rows as recorded, and both open the same object.
    let (library, dir) = library();
    fs::create_dir_all(dir.path().join("Outfit")).expect("mkdir");
    fs::write(dir.path().join("Outfit.zip"), b"z").expect("write");

    let id = created(
        &library,
        NewObject {
            paths: vec![at("Outfit", "folder"), at("Outfit.zip", "file")],
            ..Default::default()
        },
    );

    let listed = path_list_in(&library).expect("list");

    assert_eq!(listed.len(), 2);
    assert!(listed.iter().all(|p| p.object == id));
}

#[test]
fn a_grouping_has_no_path_to_list() {
    // An object with no location is not on disk, so a listing of what is
    // recorded on disk does not mention it.
    let (library, _dir) = library();
    created(&library, NewObject { properties: vec!["collection".into()], ..Default::default() });

    assert!(path_list_in(&library).expect("list").is_empty());
}

#[test]
fn a_forgotten_object_leaves_the_listing() {
    // Forgetting frees the path, and the browser has to see that: a row still
    // marked as recorded after its object is gone cannot be added again.
    let (library, dir) = library();
    fs::write(dir.path().join("a.txt"), b"a").expect("write");
    let id = created(&library, NewObject { paths: vec![at("a.txt", "file")], ..Default::default() });

    object_forget_in(&library, id).expect("forget");

    assert!(path_list_in(&library).expect("list").is_empty());
}

#[test]
fn a_listed_object_id_crosses_as_a_string() {
    // Same rule as every other id: 62 bits does not survive a JavaScript
    // number, and a rounded id opens the wrong object or none.
    let (library, dir) = library();
    fs::write(dir.path().join("a.txt"), b"a").expect("write");
    let id = created(&library, NewObject { paths: vec![at("a.txt", "file")], ..Default::default() });

    let json = serde_json::to_value(&path_list_in(&library).expect("list")).expect("serialise");

    assert_eq!(json[0]["object"], serde_json::Value::String(id.to_string()));
    assert_eq!(json[0]["path"], "a.txt");
}

// --- changes.* ------------------------------------------------------------

use yukifile::bridge::changes::*;

/// Two imports that disagree about a title, leaving one set to review.
///
/// The first import writes into a blank; the second proposes over it. That is
/// the one way a set comes to exist, so every review test starts here. The
/// second document also carries a `note`, which fills a blank and is written
/// on the spot: a set holds what needs a person, not everything the import
/// said.
fn disputed(library: &Library) -> i64 {
    let first = r#"{"version":1,"objects":[{"paths":["a.zip"],"values":{"title":"mine"}}]}"#;
    let second = r#"{"version":1,"objects":[{"paths":["a.zip"],"values":{"title":"theirs","note":"new"}}]}"#;

    import_propose_in(library, "first".into(), first.into()).expect("first");
    import_propose_in(library, "shop fetch".into(), second.into())
        .expect("second")
        .pending
        .expect("a set was opened")
}

/// The object `disputed` wrote.
fn disputed_object(library: &Library) -> i64 {
    library
        .with_connection(|connection| {
            Ok(Values::new().find_by_value(connection, "@import/key", "a.zip").expect("find"))
        })
        .expect("lookup")
        .expect("object")
}

#[test]
fn a_pending_set_is_listed_with_its_counts() {
    // "shop fetch, 1 addition and 1 modification" is a decision; "shop fetch"
    // is a click to find out.
    let (library, _dir) = library();
    let set = disputed(&library);

    let pending = changes_pending_in(&library).expect("pending");

    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].id, set);
    assert_eq!(pending[0].label, "shop fetch");
    assert_eq!(pending[0].additions, 0, "the note filled a blank and never entered the set");
    assert_eq!(pending[0].modifications, 1, "the title overwrites one");
    // A modification starts unaccepted.
    assert_eq!(pending[0].accepted, 0);
}

#[test]
fn an_import_with_no_conflict_opens_nothing_to_review() {
    let (library, _dir) = library();
    let document = r#"{"version":1,"objects":[{"paths":["a.zip"],"values":{"title":"mine"}}]}"#;
    import_propose_in(&library, "x".into(), document.into()).expect("import");

    assert!(changes_pending_in(&library).expect("pending").is_empty());
}

#[test]
fn entries_say_what_each_would_do() {
    let (library, _dir) = library();
    let set = disputed(&library);
    let object = disputed_object(&library);

    let entries = changes_entries_in(&library, set).expect("entries");

    // The note was written directly and is not up for review.
    assert_eq!(entries.len(), 1);

    let title = &entries[0];
    assert_eq!(title.field, "title");
    assert_eq!(title.kind, "modification");
    assert_eq!(title.old.as_deref(), Some("mine"));
    assert_eq!(title.new.as_deref(), Some("theirs"));
    assert!(!title.accepted);
    assert_eq!(title.object, object);
}

#[test]
fn an_entrys_object_id_crosses_as_a_string() {
    let (library, _dir) = library();
    let set = disputed(&library);
    let object = disputed_object(&library);

    let json = serde_json::to_value(changes_entries_in(&library, set).expect("entries"))
        .expect("serialise");

    assert_eq!(json[0]["object"], serde_json::Value::String(object.to_string()));
}

#[test]
fn entries_of_a_set_that_does_not_exist_say_so() {
    // An empty list would read as "nothing proposed", which is a different
    // fact from "no such set".
    let (library, _dir) = library();

    assert!(matches!(
        changes_entries_in(&library, 999),
        Err(BridgeError::NoSuchSet(999))
    ));
}

#[test]
fn accepting_one_entry_and_applying_writes_it() {
    let (library, _dir) = library();
    let set = disputed(&library);
    let object = disputed_object(&library);
    let title = changes_entries_in(&library, set)
        .expect("entries")
        .into_iter()
        .find(|e| e.field == "title")
        .expect("title");

    changes_accept_in(&library, title.id, true).expect("accept");
    let applied = changes_apply_in(&library, set).expect("apply");

    assert_eq!(applied.changed, 1);
    assert_eq!(applied.declined, 0);

    let view = object_get_in(&library, object).expect("get");
    let value = view.values.iter().find(|v| v.path == "title").expect("title");
    assert_eq!(value.value, "theirs");

    // Applying records history for the overwrite, so the old value is
    // recoverable from the page.
    let history = history_of_in(&library, object).expect("history");
    assert!(history.iter().any(|h| h.field == "title" && h.old.as_deref() == Some("mine")));
}

#[test]
fn applying_with_the_defaults_fills_blanks_and_keeps_decisions() {
    // The whole point of the default split: pressing apply without reading
    // loses nothing a person chose.
    let (library, _dir) = library();
    let set = disputed(&library);
    let object = disputed_object(&library);

    let applied = changes_apply_in(&library, set).expect("apply");

    assert_eq!(applied.changed, 0);
    assert_eq!(applied.declined, 1);
    let view = object_get_in(&library, object).expect("get");
    let title = view.values.iter().find(|v| v.path == "title").expect("title");
    assert_eq!(title.value, "mine");
    // The blank was filled at import time, before any review.
    assert!(view.values.iter().any(|v| v.path == "note"));
}

#[test]
fn declining_everything_and_applying_closes_the_set_without_writing() {
    let (library, _dir) = library();
    let set = disputed(&library);

    let declined = changes_accept_all_in(&library, set, false).expect("decline");
    assert_eq!(declined, 1);
    let applied = changes_apply_in(&library, set).expect("apply");

    assert_eq!(applied.changed, 0);
    assert_eq!(applied.declined, 1);
    assert!(changes_pending_in(&library).expect("pending").is_empty());
}

#[test]
fn accept_additions_never_touches_a_modification() {
    // Even after a sweep that accepted everything, the bulk action's answer
    // is about additions only. A set with none has nothing for it to do.
    let (library, _dir) = library();
    let set = disputed(&library);
    changes_accept_all_in(&library, set, true).expect("accept all");
    changes_accept_all_in(&library, set, false).expect("decline all");

    let accepted = changes_accept_additions_in(&library, set).expect("additions");

    assert_eq!(accepted, 0);
    let entries = changes_entries_in(&library, set).expect("entries");
    assert!(!entries[0].accepted, "a modification was swept up");
}

#[test]
fn a_set_cannot_be_applied_twice() {
    let (library, _dir) = library();
    let set = disputed(&library);
    changes_apply_in(&library, set).expect("first");

    assert!(matches!(
        changes_apply_in(&library, set),
        Err(BridgeError::AlreadyApplied(_))
    ));
}

#[test]
fn a_decided_set_stays_decided() {
    // Declined entries stay as the record of what was offered and refused.
    // Letting that record change afterwards would make it say something other
    // than what happened.
    let (library, _dir) = library();
    let set = disputed(&library);
    let title = changes_entries_in(&library, set)
        .expect("entries")
        .into_iter()
        .find(|e| e.field == "title")
        .expect("title");
    changes_apply_in(&library, set).expect("apply");

    assert!(matches!(
        changes_accept_in(&library, title.id, true),
        Err(BridgeError::AlreadyApplied(_))
    ));
    assert!(matches!(
        changes_accept_all_in(&library, set, true),
        Err(BridgeError::AlreadyApplied(_))
    ));
    assert!(matches!(
        changes_accept_additions_in(&library, set),
        Err(BridgeError::AlreadyApplied(_))
    ));
}

#[test]
fn accepting_an_entry_that_does_not_exist_says_so() {
    let (library, _dir) = library();

    assert!(matches!(
        changes_accept_in(&library, 999, true),
        Err(BridgeError::NoSuchChange(999))
    ));
}

#[test]
fn a_field_that_moved_refuses_to_be_overwritten_and_names_itself() {
    // Between the proposal and the review, something else changed the title.
    // Applying would overwrite that without anyone seeing it, so the apply is
    // refused -- and the refusal has to say which field, or the screen can
    // only say "something moved".
    let (library, _dir) = library();
    let set = disputed(&library);
    let object = disputed_object(&library);
    let title = changes_entries_in(&library, set)
        .expect("entries")
        .into_iter()
        .find(|e| e.field == "title")
        .expect("title");
    changes_accept_in(&library, title.id, true).expect("accept");

    library
        .with_connection_mut(|connection| {
            Values::new().overwrite(connection, object, "title", "changed meanwhile").expect("overwrite");
            Ok(())
        })
        .expect("write");

    let refused = changes_apply_in(&library, set);

    match refused {
        Err(BridgeError::Stale { object: who, field, expected, found }) => {
            assert_eq!(who, object.to_string());
            assert_eq!(field, "title");
            assert_eq!(expected.as_deref(), Some("mine"));
            assert_eq!(found.as_deref(), Some("changed meanwhile"));
        }
        other => panic!("expected a stale refusal, got {other:?}"),
    }

    // The meanwhile value survived, and the set is still open for whoever
    // holds the screen to decide what to do about it.
    let view = object_get_in(&library, object).expect("get");
    let title = view.values.iter().find(|v| v.path == "title").expect("title");
    assert_eq!(title.value, "changed meanwhile");
    assert_eq!(changes_pending_in(&library).expect("pending").len(), 1);
}

#[test]
fn a_stale_refusal_serialises_with_its_detail() {
    // The frontend switches on `kind` and reads `detail`; a struct variant has
    // to land as an object there, not as a string somebody would parse.
    let error = BridgeError::Stale {
        object: "42".into(),
        field: "title".into(),
        expected: Some("mine".into()),
        found: None,
    };

    let json = serde_json::to_value(&error).expect("serialise");

    assert_eq!(json["kind"], "stale");
    assert_eq!(json["detail"]["field"], "title");
    assert_eq!(json["detail"]["object"], "42");
    assert_eq!(json["detail"]["found"], serde_json::Value::Null);
}

// --- changing an object ---------------------------------------------------

use yukifile::bridge::objects::{
    object_edge_add_in, object_edge_remove_in, object_path_add_in, object_path_move_in, object_path_remove_in,
    object_property_add_in, object_property_remove_in, object_value_set_in, TargetAt, WrittenView,
};

/// The bare `title` as a person reads it off the object.
fn bare_title(library: &Library, id: i64) -> Option<String> {
    object_get_in(library, id)
        .expect("get")
        .values
        .into_iter()
        .find(|v| v.path == "title")
        .map(|v| v.value)
}

#[test]
fn setting_an_empty_field_adds_and_records_nothing_to_undo() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    let written = object_value_set_in(&library, id, "title", "Cinder Maid").expect("set");

    assert_eq!(written, WrittenView::Added);
    assert_eq!(bare_title(&library, id).as_deref(), Some("Cinder Maid"));
    // History is written: a person made this, and the page shows it as such.
    let history = history_of_in(&library, id).expect("history");
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].old, None);
    assert_eq!(history[0].new.as_deref(), Some("Cinder Maid"));
}

#[test]
fn setting_a_held_field_replaces_it_where_an_import_would_have_proposed() {
    // The person is the review. An import over "mine" opens a set; a person
    // typing over "mine" means it.
    let (library, _dir) = library();
    let id = object_with(&library, &[("title", "mine")]);

    let written = object_value_set_in(&library, id, "title", "theirs").expect("set");

    assert_eq!(written, WrittenView::Replaced);
    assert_eq!(bare_title(&library, id).as_deref(), Some("theirs"));
    assert!(changes_pending_in(&library).expect("pending").is_empty());

    let history = history_of_in(&library, id).expect("history");
    assert_eq!(history[0].old.as_deref(), Some("mine"));
    assert_eq!(history[0].new.as_deref(), Some("theirs"));
}

#[test]
fn an_empty_value_clears_the_field_and_says_so_in_history() {
    let (library, _dir) = library();
    let id = object_with(&library, &[("title", "mine")]);

    let written = object_value_set_in(&library, id, "title", "").expect("clear");

    assert_eq!(written, WrittenView::Cleared);
    assert_eq!(bare_title(&library, id), None);
    let history = history_of_in(&library, id).expect("history");
    assert_eq!(history[0].new, None);
}

#[test]
fn setting_what_is_already_there_changes_nothing_and_records_nothing() {
    // Pressing save on an unchanged field must not leave a history row
    // saying nothing happened.
    let (library, _dir) = library();
    let id = object_with(&library, &[("title", "mine")]);

    let written = object_value_set_in(&library, id, "title", "mine").expect("set");

    assert_eq!(written, WrittenView::Unchanged);
    assert!(history_of_in(&library, id).expect("history").is_empty());
}

#[test]
fn a_bare_value_outranks_every_source_and_clearing_it_hands_back() {
    // What a person's own value means. A shop's title is a source; theirs is
    // the answer. Clearing it is "never mind, use the shops'".
    let (library, _dir) = library();
    mount(&library, "booth", 1, 0);
    let registry = registry_sharing("booth", &["title"]);
    let id = object_with(&library, &[("booth#1/title", "shop name")]);

    object_value_set_in(&library, id, "title", "my name").expect("set");
    let view = object_flat_in(&library, Some(&registry), id).expect("flat");
    assert_eq!(view.shared["title"][0].value, "my name");

    object_value_set_in(&library, id, "title", "").expect("clear");
    let view = object_flat_in(&library, Some(&registry), id).expect("flat");
    assert_eq!(view.shared["title"][0].value, "shop name");
}

#[test]
fn a_namespaced_value_mounts_its_property_so_it_can_be_seen() {
    // A value under an unmounted property waits in storage, invisible.
    // Nobody typing one wants that.
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    object_value_set_in(&library, id, "vrchat#1/category", "clothing").expect("set");

    let view = object_flat_in(&library, None, id).expect("flat");
    let region = view.regions.iter().find(|r| r.property == "vrchat").expect("region");
    assert_eq!(region.fields["category"], "clothing");
}

#[test]
fn the_import_key_cannot_be_edited() {
    // The next import of the same document would create a duplicate.
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    assert!(matches!(
        object_value_set_in(&library, id, "@import/key", "x"),
        Err(BridgeError::BadRequest(_))
    ));
}

#[test]
fn a_path_that_is_not_a_value_path_is_refused_in_words() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    for bad in ["a/b/c", "title#1", "has space", ""] {
        assert!(
            matches!(object_value_set_in(&library, id, bad, "x"), Err(BridgeError::BadRequest(_))),
            "{bad:?} was accepted"
        );
    }
}

#[test]
fn setting_a_value_on_a_missing_object_says_so() {
    let (library, _dir) = library();

    assert!(matches!(
        object_value_set_in(&library, 99_999, "title", "x"),
        Err(BridgeError::NoSuchObject(_))
    ));
}

#[test]
fn a_property_can_be_added_after_the_fact_and_is_carried() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    object_property_add_in(&library, id, "vrchat").expect("add");

    let view = object_flat_in(&library, None, id).expect("flat");
    assert!(view.carries.contains(&"vrchat#1".to_string()), "{:?}", view.carries);
    // And mounted, so its region draws.
    assert!(mount_order_in(&library).expect("mounts").iter().any(|m| m.namespace == "vrchat"));
}

#[test]
fn removing_a_property_keeps_what_was_typed_under_it() {
    // Undoing a mis-click must not destroy what came before it. The values
    // read back the moment the property returns.
    let (library, _dir) = library();
    let id = object_with(&library, &[]);
    object_property_add_in(&library, id, "vrchat").expect("add");
    object_value_set_in(&library, id, "vrchat#1/category", "clothing").expect("set");

    object_property_remove_in(&library, id, "vrchat").expect("remove");
    let gone = object_get_in(&library, id).expect("get");
    assert!(gone.values.iter().any(|v| v.path == "vrchat#1/category"), "the value was destroyed");

    object_property_add_in(&library, id, "vrchat").expect("add again");
    let back = object_flat_in(&library, None, id).expect("flat");
    assert_eq!(back.regions[0].fields["category"], "clothing");
}

#[test]
fn a_property_name_that_is_not_one_is_refused_on_add_too() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    assert!(matches!(
        object_property_add_in(&library, id, "paper#1"),
        Err(BridgeError::BadRequest(_))
    ));
    assert!(matches!(
        object_property_add_in(&library, id, "@pin"),
        Err(BridgeError::BadRequest(_))
    ));
}

/// A vocabulary with one term in it.
fn term(library: &Library, vocab: &str, id: &str, label: &str) {
    library
        .with_connection(|connection| {
            yukifile::store::vocab::put_term(connection, vocab, id, label).expect("term");
            Ok(())
        })
        .expect("put term");
}

#[test]
fn an_edge_to_a_term_can_be_added_and_read_back() {
    // "This outfit fits Manuka", said by the person looking at it.
    let (library, _dir) = library();
    let id = object_with(&library, &[]);
    term(&library, "avatar", "manuka", "Manuka");

    object_edge_add_in(
        &library,
        id,
        "supports",
        TargetAt::Term { vocab: "avatar".into(), term: "manuka".into() },
    )
    .expect("add");

    let edges = object_edges_in(&library, id).expect("edges");
    assert_eq!(edges.len(), 1);
    assert_eq!(edges[0].kind, "supports");
}

#[test]
fn an_edge_to_a_term_that_does_not_exist_names_it() {
    // The foreign key would refuse it as "the database is broken". Naming the
    // term is what lets the person add it.
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    let refused = object_edge_add_in(
        &library,
        id,
        "supports",
        TargetAt::Term { vocab: "avatar".into(), term: "nobody".into() },
    );

    match refused {
        Err(BridgeError::BadRequest(detail)) => assert!(detail.contains("nobody"), "{detail}"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn an_edge_to_another_object_is_resolved_by_its_string_id() {
    let (library, _dir) = library();
    let folder = object_with(&library, &[]);
    let file = object_with(&library, &[]);

    object_edge_add_in(
        &library,
        folder,
        "contains",
        TargetAt::Object { id: file.to_string() },
    )
    .expect("add");

    // The hierarchy the object list draws is these edges.
    let inside = object_ids_scoped(&library, None, 10, Some(folder)).expect("ids");
    assert_eq!(inside.ids, vec![file]);
}

#[test]
fn an_edge_to_an_object_that_does_not_exist_is_refused() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    assert!(matches!(
        object_edge_add_in(&library, id, "contains", TargetAt::Object { id: "99999".into() }),
        Err(BridgeError::NoSuchObject(_))
    ));
}

#[test]
fn adding_an_edge_twice_keeps_one_and_removing_it_leaves_none() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);
    term(&library, "avatar", "manuka", "Manuka");
    let target = TargetAt::Term { vocab: "avatar".into(), term: "manuka".into() };

    object_edge_add_in(&library, id, "supports", target.clone()).expect("add");
    object_edge_add_in(&library, id, "supports", target.clone()).expect("again");
    assert_eq!(object_edges_in(&library, id).expect("edges").len(), 1);

    object_edge_remove_in(&library, id, "supports", target.clone()).expect("remove");
    assert!(object_edges_in(&library, id).expect("edges").is_empty());
    // Removing what is gone is not an error: the end state is what was asked.
    object_edge_remove_in(&library, id, "supports", target).expect("remove again");
}

#[test]
fn an_edge_kind_with_whitespace_is_not_one() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);
    term(&library, "avatar", "manuka", "Manuka");

    for bad in ["", " ", "fits avatar"] {
        assert!(
            matches!(
                object_edge_add_in(
                    &library,
                    id,
                    bad,
                    TargetAt::Term { vocab: "avatar".into(), term: "manuka".into() }
                ),
                Err(BridgeError::BadRequest(_))
            ),
            "{bad:?} was accepted"
        );
    }
}

#[test]
fn a_second_location_joins_the_object() {
    // The 43 products that exist as a folder and the zip it came from.
    let (library, dir) = library();
    fs::create_dir_all(dir.path().join("Outfit")).expect("mkdir");
    fs::write(dir.path().join("Outfit.zip"), b"z").expect("write");
    let id = created(&library, NewObject { paths: vec![at("Outfit", "folder")], ..Default::default() });

    object_path_add_in(&library, id, at("Outfit.zip", "file")).expect("add");

    let view = object_flat_in(&library, None, id).expect("flat");
    let mut paths: Vec<&str> = view.locations.iter().map(|l| l.path.as_str()).collect();
    paths.sort();
    assert_eq!(paths, ["Outfit", "Outfit.zip"]);
}

#[test]
fn a_location_another_object_holds_is_refused_by_name() {
    let (library, dir) = library();
    fs::write(dir.path().join("a.zip"), b"z").expect("write");
    let holder = created(&library, NewObject { paths: vec![at("a.zip", "file")], ..Default::default() });
    let other = object_with(&library, &[]);

    let refused = object_path_add_in(&library, other, at("a.zip", "file"));

    assert!(matches!(refused, Err(BridgeError::PathTaken(ref p)) if p == "a.zip"), "{refused:?}");
    // Still the holder's.
    assert_eq!(object_flat_in(&library, None, holder).expect("flat").locations.len(), 1);
}

#[test]
fn a_location_that_is_not_on_disk_is_refused() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);

    assert!(matches!(
        object_path_add_in(&library, id, at("nowhere.zip", "file")),
        Err(BridgeError::NotFound(_))
    ));
}

#[test]
fn taking_a_location_away_leaves_the_object_and_frees_the_path() {
    let (library, dir) = library();
    fs::write(dir.path().join("a.zip"), b"z").expect("write");
    let id = created(&library, NewObject { paths: vec![at("a.zip", "file")], ..Default::default() });

    object_path_remove_in(&library, id, "a.zip").expect("remove");

    let view = object_flat_in(&library, None, id).expect("flat");
    assert!(view.locations.is_empty(), "the object became a grouping, and that is allowed");
    assert!(path_list_in(&library).expect("list").is_empty());
}

#[test]
fn a_location_can_only_be_taken_from_the_object_that_holds_it() {
    // Otherwise this is a silent edit to an object nobody was looking at.
    let (library, dir) = library();
    fs::write(dir.path().join("a.zip"), b"z").expect("write");
    let holder = created(&library, NewObject { paths: vec![at("a.zip", "file")], ..Default::default() });
    let other = object_with(&library, &[]);

    assert!(matches!(
        object_path_remove_in(&library, other, "a.zip"),
        Err(BridgeError::BadRequest(_))
    ));
    assert_eq!(object_flat_in(&library, None, holder).expect("flat").locations.len(), 1);

    assert!(matches!(
        object_path_remove_in(&library, holder, "never-recorded.zip"),
        Err(BridgeError::NotFound(_))
    ));
}

#[test]
fn a_target_deserialises_in_the_shape_edges_are_read_in() {
    // A panel that read `{ "target": "term", "vocab": ..., "term": ... }` can
    // hand it straight back.
    let term: TargetAt =
        serde_json::from_str(r#"{"target":"term","vocab":"avatar","term":"manuka"}"#).expect("term");
    assert_eq!(term, TargetAt::Term { vocab: "avatar".into(), term: "manuka".into() });

    let object: TargetAt = serde_json::from_str(r#"{"target":"object","id":"42"}"#).expect("object");
    assert_eq!(object, TargetAt::Object { id: "42".into() });
}

// --- term.vocabularies and term.objects ------------------------------------

/// An edge from an object to a term, by hand.
fn points(library: &Library, object: i64, kind: &str, vocab: &str, term: &str) {
    library
        .with_connection(|connection| {
            yukifile::store::edges::add(
                connection,
                object,
                kind,
                &yukifile::store::edges::Target::Term { vocab: vocab.into(), id: term.into() },
            )
            .expect("edge");
            Ok(())
        })
        .expect("point");
}

#[test]
fn vocabularies_come_from_what_the_library_holds() {
    // A large library's avatars arrive by import, not by a plugin declaring them.
    let (library, _dir) = library();
    assert!(term_vocabularies_in(&library).expect("none").is_empty());

    term(&library, "avatar", "manuka", "Manuka");
    term(&library, "author", "velvetine", "Velvetine");
    term(&library, "avatar", "lapwing", "Lapwing");

    assert_eq!(term_vocabularies_in(&library).expect("vocabs"), ["author", "avatar"]);
}

#[test]
fn what_points_at_a_term_comes_back_with_its_kind() {
    // "What fits Manuka?", answered from what is owned. The kind is the
    // difference between supports and owned, so it rides along.
    let (library, _dir) = library();
    term(&library, "avatar", "manuka", "Manuka");
    let outfit = object_with(&library, &[("title", "Cinder Maid")]);
    let hair = object_with(&library, &[("title", "Low Ponytail")]);
    let unrelated = object_with(&library, &[]);
    points(&library, outfit, "supports", "avatar", "manuka");
    points(&library, outfit, "owned", "avatar", "manuka");
    points(&library, hair, "supports", "avatar", "manuka");

    let found = term_objects_in(&library, "avatar".into(), "manuka".into()).expect("objects");

    let mut pairs: Vec<(i64, &str)> = found.iter().map(|p| (p.object, p.kind.as_str())).collect();
    pairs.sort();
    let mut expected = vec![(outfit, "supports"), (outfit, "owned"), (hair, "supports")];
    expected.sort();
    assert_eq!(pairs, expected);
    assert!(!found.iter().any(|p| p.object == unrelated));
}

#[test]
fn a_term_nothing_points_at_lists_nothing_and_so_does_one_that_is_not_there() {
    // A page for a term still draws either way, saying so. Refusing would
    // make "no such term" and "nothing fits it" look like an error apiece.
    let (library, _dir) = library();
    term(&library, "avatar", "manuka", "Manuka");

    assert!(term_objects_in(&library, "avatar".into(), "manuka".into()).expect("empty").is_empty());
    assert!(term_objects_in(&library, "avatar".into(), "nobody".into()).expect("missing").is_empty());
}

#[test]
fn a_pointer_crosses_with_its_object_id_as_a_string() {
    let (library, _dir) = library();
    term(&library, "avatar", "manuka", "Manuka");
    let outfit = object_with(&library, &[]);
    points(&library, outfit, "supports", "avatar", "manuka");

    let json = serde_json::to_value(term_objects_in(&library, "avatar".into(), "manuka".into()).expect("objects"))
        .expect("serialise");

    assert_eq!(json[0]["object"], serde_json::Value::String(outfit.to_string()));
    assert_eq!(json[0]["kind"], "supports");
}

#[test]
fn forgetting_an_object_takes_its_pointers_with_it() {
    // The schema cascades; the term page has to see it, or a forgotten
    // outfit keeps "fitting" an avatar.
    let (library, _dir) = library();
    term(&library, "avatar", "manuka", "Manuka");
    let outfit = object_with(&library, &[]);
    points(&library, outfit, "supports", "avatar", "manuka");

    object_forget_in(&library, outfit).expect("forget");

    assert!(term_objects_in(&library, "avatar".into(), "manuka".into()).expect("objects").is_empty());
}

// --- unitypackage.list ------------------------------------------------------

/// A real package, written by the same crates the reader uses.
fn unity_package(assets: &[(&str, &str, Option<&[u8]>, bool)]) -> Vec<u8> {
    yukifile::commands::unitypackage::fixture::package(assets)
}

#[test]
fn a_package_on_disk_lists_its_assets() {
    let (library, dir) = library();
    dir.file(
        "puffy.unitypackage",
        &unity_package(&[("g1", "Assets/[umbel-farm]/puffy-bob/body.fbx", Some(b"fbx"), false)]),
    );

    let listed = unitypackage_list_in(&library, "puffy.unitypackage".into(), None).expect("list");

    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].path, "Assets/[umbel-farm]/puffy-bob/body.fbx");
    assert_eq!(listed[0].size, Some(3));
}

#[test]
fn a_package_inside_a_zip_lists_through_the_zip() {
    // zip, then gzip, then tar. 54 of a large library's never-unpacked zips
    // hold packages, and this is what makes them visible.
    let (library, dir) = library();
    let inner = unity_package(&[("g", "Assets/Hearth/outfit.prefab", Some(b"p"), true)]);
    dir.zip("Hearth.zip", &[("Hearth/outfit.unitypackage", &inner)]);

    let listed = unitypackage_list_in(
        &library,
        "Hearth.zip".into(),
        Some("Hearth/outfit.unitypackage".into()),
    )
    .expect("list");

    assert_eq!(listed[0].path, "Assets/Hearth/outfit.prefab");
    assert!(listed[0].has_preview);
}

#[test]
fn a_member_the_zip_does_not_hold_is_not_found_by_name() {
    let (library, dir) = library();
    dir.zip("a.zip", &[("readme.txt", b"hi")]);

    let refused = unitypackage_list_in(&library, "a.zip".into(), Some("gone.unitypackage".into()));

    match refused {
        Err(BridgeError::NotFound(shown)) => assert!(shown.contains("gone"), "{shown}"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_file_that_is_not_a_package_says_so() {
    let (library, dir) = library();
    dir.file("notes.txt", b"not gzipped");

    assert!(matches!(
        unitypackage_list_in(&library, "notes.txt".into(), None),
        Err(BridgeError::NotAnArchive(_))
    ));
}

#[test]
fn a_package_outside_the_library_is_refused_by_the_command() {
    // The target has to exist and be real, as the archive test says: a path
    // that is merely missing is refused for the wrong reason.
    let (library, dir) = library();
    let outside = dir.path().parent().expect("parent").join("yukifile-outside.unitypackage");
    fs::write(&outside, unity_package(&[("g", "Assets/secret.txt", Some(b"s"), false)])).expect("write");

    let attempt = unitypackage_list_in(&library, "../yukifile-outside.unitypackage".into(), None);
    let _ = fs::remove_file(&outside);

    assert!(matches!(attempt, Err(BridgeError::OutsideLibrary(_))), "{attempt:?}");
}

#[test]
fn a_missing_package_is_not_found() {
    let (library, _dir) = library();

    assert!(matches!(
        unitypackage_list_in(&library, "nowhere.unitypackage".into(), None),
        Err(BridgeError::NotFound(_))
    ));
}

// --- library.reconcile ------------------------------------------------------

use yukifile::bridge::rescan::library_reconcile_in;

#[test]
fn a_rescan_on_a_library_that_matches_the_disk_does_nothing_the_second_time() {
    // A location added by hand carries no size or mtime, so the first look
    // fills them in and counts it as changed. The second look has nothing to
    // say, which is the property worth having.
    let (library, dir) = library();
    fs::write(dir.path().join("a.zip"), b"z").expect("write");
    created(&library, NewObject { paths: vec![at("a.zip", "file")], ..Default::default() });

    let first = library_reconcile_in(&library).expect("first");
    assert_eq!((first.moved, first.touched, first.removed), (0, 1, 0));

    let second = library_reconcile_in(&library).expect("second");
    assert_eq!((second.moved, second.touched, second.removed), (0, 0, 0));
    assert!(second.added.is_empty());
    assert!(second.candidates.is_empty());
}

#[test]
fn a_deleted_file_loses_its_location_and_the_object_stays() {
    // The object becomes a grouping. Whether to forget it is the person's
    // call, and the page has the button.
    let (library, dir) = library();
    fs::write(dir.path().join("a.zip"), b"z").expect("write");
    let id = created(&library, NewObject { paths: vec![at("a.zip", "file")], ..Default::default() });
    fs::remove_file(dir.path().join("a.zip")).expect("delete");

    let view = library_reconcile_in(&library).expect("rescan");

    assert_eq!(view.removed, 1);
    let flat = object_flat_in(&library, None, id).expect("flat");
    assert!(flat.locations.is_empty());
}

#[test]
fn a_new_path_is_reported_and_not_recorded() {
    // What counts as an object is a plugin's judgement.
    let (library, dir) = library();
    fs::write(dir.path().join("new.zip"), b"z").expect("write");

    let view = library_reconcile_in(&library).expect("rescan");

    assert_eq!(view.added, vec!["new.zip".to_string()]);
    assert!(path_list_in(&library).expect("paths").is_empty());
}

#[test]
fn a_rename_without_a_hash_is_a_question_not_an_answer() {
    // 33 of a large library's products are a folder and a zip sharing a
    // stem. A basename match proves nothing on its own.
    let (library, dir) = library();
    fs::create_dir_all(dir.path().join("Clothing")).expect("mkdir");
    fs::write(dir.path().join("outfit.zip"), b"z").expect("write");
    let id = created(&library, NewObject { paths: vec![at("outfit.zip", "file")], ..Default::default() });
    fs::rename(dir.path().join("outfit.zip"), dir.path().join("Clothing").join("outfit.zip")).expect("move");

    let view = library_reconcile_in(&library).expect("rescan");

    assert_eq!(view.moved, 0);
    assert_eq!(view.candidates.len(), 1);
    assert_eq!(view.candidates[0].object, id);
    assert_eq!(view.candidates[0].from, "outfit.zip");
    assert_eq!(view.candidates[0].to, "Clothing/outfit.zip");
    assert_eq!(view.candidates[0].kind, "file");
    // The question is not applied: the old location stays until the person
    // answers, so the object is never without it in between. The new folder
    // is new; the candidate's new side is not counted among the new.
    assert_eq!(view.removed, 0);
    assert_eq!(object_flat_in(&library, None, id).expect("flat").locations[0].path, "outfit.zip");
    assert_eq!(view.added, vec!["Clothing".to_string(), "Clothing/outfit.zip".to_string()]);
}

#[test]
fn a_confirmed_candidate_moves_the_location_whole() {
    // The same row under a new path: identity, and what was known about it.
    let (library, dir) = library();
    fs::write(dir.path().join("outfit.zip"), b"same bytes").expect("write");
    let id = created(&library, NewObject { paths: vec![at("outfit.zip", "file")], ..Default::default() });
    let hash = hash_of_in(&library, "outfit.zip".into()).expect("hash");
    library
        .with_connection(|connection| {
            yukifile::store::paths::record(connection, id, "outfit.zip", yukifile::scan::walk::Kind::File, Some(10), Some(5), Some(&hash)).expect("record");
            Ok(())
        })
        .expect("store");
    fs::create_dir_all(dir.path().join("Clothing")).expect("mkdir");
    fs::rename(dir.path().join("outfit.zip"), dir.path().join("Clothing").join("outfit.zip")).expect("move");

    object_path_move_in(&library, id, "outfit.zip", "Clothing/outfit.zip").expect("move");

    let known = library.with_connection(|c| Ok(yukifile::store::paths::known(c).expect("known"))).expect("known");
    assert_eq!(known.len(), 1);
    assert_eq!(known[0].path, "Clothing/outfit.zip");
    assert_eq!(known[0].hash.as_deref(), Some(hash.as_str()), "the hash survived the move");
    assert_eq!(known[0].object, id);

    // And the next rescan has nothing to ask.
    let view = library_reconcile_in(&library).expect("rescan");
    assert!(view.candidates.is_empty());
    assert_eq!(view.removed, 0);
}

#[test]
fn a_move_is_refused_from_the_wrong_object_to_a_taken_path_or_off_the_disk() {
    let (library, dir) = library();
    fs::write(dir.path().join("a.zip"), b"a").expect("write");
    fs::write(dir.path().join("b.zip"), b"b").expect("write");
    fs::write(dir.path().join("c.zip"), b"c").expect("write");
    let a = created(&library, NewObject { paths: vec![at("a.zip", "file")], ..Default::default() });
    let b = created(&library, NewObject { paths: vec![at("b.zip", "file")], ..Default::default() });

    // The target is on disk, so what refuses this is that a.zip is not b's.
    assert!(matches!(object_path_move_in(&library, b, "a.zip", "c.zip"), Err(BridgeError::BadRequest(_))));
    assert!(matches!(object_path_move_in(&library, a, "a.zip", "b.zip"), Err(BridgeError::PathTaken(_))));
    assert!(matches!(object_path_move_in(&library, a, "a.zip", "nowhere.zip"), Err(BridgeError::NotFound(_))));
    assert!(matches!(object_path_move_in(&library, a, "gone.zip", "b.zip"), Err(BridgeError::NotFound(_) | BridgeError::PathTaken(_))));
}

#[test]
fn a_rename_with_a_stored_hash_is_proven_and_applied() {
    let (library, dir) = library();
    fs::write(dir.path().join("outfit.zip"), b"same bytes").expect("write");
    let id = created(&library, NewObject { paths: vec![at("outfit.zip", "file")], ..Default::default() });
    let hash = hash_of_in(&library, "outfit.zip".into()).expect("hash");
    library
        .with_connection(|connection| {
            yukifile::store::paths::record(
                connection,
                id,
                "outfit.zip",
                yukifile::scan::walk::Kind::File,
                Some(10),
                None,
                Some(&hash),
            )
            .expect("record hash");
            Ok(())
        })
        .expect("store hash");
    fs::create_dir_all(dir.path().join("Clothing")).expect("mkdir");
    fs::rename(dir.path().join("outfit.zip"), dir.path().join("Clothing").join("outfit.zip")).expect("move");

    let view = library_reconcile_in(&library).expect("rescan");

    assert_eq!(view.moved, 1, "{view:?}");
    assert!(view.candidates.is_empty());
    let flat = object_flat_in(&library, None, id).expect("flat");
    assert_eq!(flat.locations[0].path, "Clothing/outfit.zip");
}

#[test]
fn the_librarys_own_folder_is_never_a_new_path() {
    let (library, _dir) = library();

    let view = library_reconcile_in(&library).expect("rescan");

    assert!(view.added.iter().all(|p| !p.contains(".yukifile")), "{:?}", view.added);
}

// --- cover.set --------------------------------------------------------------

use yukifile::bridge::covers::{cover_set_in, CoverSource};

/// A real PNG, generated.
fn png_bytes(width: u32, height: u32) -> Vec<u8> {
    let img = image::RgbaImage::from_pixel(width, height, image::Rgba([10, 200, 10, 255]));
    let mut out = Vec::new();
    image::DynamicImage::ImageRgba8(img)
        .write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png)
        .expect("encode");
    out
}

#[test]
fn a_cover_from_a_file_is_stored_scaled_and_pointed_at() {
    let (library, dir) = library();
    fs::write(dir.path().join("promo.png"), png_bytes(1600, 800)).expect("write");
    let id = object_with(&library, &[]);

    let stored = cover_set_in(&library, id, CoverSource::File { path: "promo.png".into() }, false).expect("cover");

    assert!(stored.starts_with(".yukifile/covers/"), "{stored}");
    let on_disk = image::open(dir.path().join(&stored)).expect("open");
    assert_eq!((on_disk.width(), on_disk.height()), (512, 256));
    // The field holds it, as a person's own value.
    let view = object_flat_in(&library, None, id).expect("flat");
    assert_eq!(view.shared["cover"][0].value, stored);
    assert_eq!(view.shared["cover"][0].from, None);
    // And it is a URL the viewer can fetch, since it sits inside the root.
    assert!(library.resolve(&stored).is_ok());
}

#[test]
fn a_cover_from_inside_a_zip_never_unpacks_the_zip() {
    let (library, dir) = library();
    dir.zip("product.zip", &[("promo/cover.png", &png_bytes(300, 300)), ("readme.txt", b"hi")]);
    let id = object_with(&library, &[]);

    let stored = cover_set_in(
        &library,
        id,
        CoverSource::Member { path: "product.zip".into(), member: "promo/cover.png".into() },
        false,
    )
    .expect("cover");

    assert!(dir.path().join(&stored).is_file());
    assert!(!dir.path().join("promo").exists(), "the zip was unpacked");
}

#[test]
fn a_cover_from_a_package_preview_by_guid() {
    let (library, dir) = library();
    let preview = png_bytes(64, 64);
    dir.file(
        "outfit.unitypackage",
        &yukifile::commands::unitypackage::fixture::package(&[("g1", "Assets/x/a.fbx", Some(b"fbx"), false)]),
    );
    // The fixture writes a stub preview; build one carrying a real image.
    let mut tar = tar::Builder::new(Vec::new());
    for (name, bytes) in [("g1/pathname", b"Assets/x/a.fbx".as_slice()), ("g1/asset", b"fbx"), ("g1/preview.png", preview.as_slice())] {
        let mut header = tar::Header::new_gnu();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        tar.append_data(&mut header, name, bytes).expect("append");
    }
    let tar = tar.into_inner().expect("tar");
    let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    gz.write_all(&tar).expect("gz");
    dir.file("outfit.unitypackage", &gz.finish().expect("finish"));
    let id = object_with(&library, &[]);

    let stored = cover_set_in(
        &library,
        id,
        CoverSource::Preview { path: "outfit.unitypackage".into(), member: None, guid: "g1".into() },
        false,
    )
    .expect("cover");
    assert!(dir.path().join(&stored).is_file());

    let missing = cover_set_in(
        &library,
        id,
        CoverSource::Preview { path: "outfit.unitypackage".into(), member: None, guid: "nobody".into() },
        false,
    );
    assert!(matches!(missing, Err(BridgeError::NotFound(_))), "{missing:?}");
}

#[test]
fn a_file_that_is_not_an_image_is_refused_and_the_field_untouched() {
    let (library, dir) = library();
    dir.file("notes.txt", b"not a picture");
    let id = object_with(&library, &[]);

    assert!(matches!(
        cover_set_in(&library, id, CoverSource::File { path: "notes.txt".into() }, false),
        Err(BridgeError::BadRequest(_))
    ));
    assert!(object_flat_in(&library, None, id).expect("flat").shared.get("cover").is_none());
}

#[test]
fn a_cover_outside_the_library_is_refused() {
    let (library, _dir) = library();
    let id = object_with(&library, &[]);
    assert!(matches!(
        cover_set_in(&library, id, CoverSource::File { path: "../elsewhere.png".into() }, false),
        Err(BridgeError::OutsideLibrary(_) | BridgeError::NotFound(_))
    ));
}

#[test]
fn a_cover_source_deserialises_tagged() {
    let source: CoverSource =
        serde_json::from_str(r#"{"from":"preview","path":"a.zip","member":"x/y.unitypackage","guid":"g"}"#).expect("parse");
    assert_eq!(
        source,
        CoverSource::Preview { path: "a.zip".into(), member: Some("x/y.unitypackage".into()), guid: "g".into() }
    );
    let file: CoverSource = serde_json::from_str(r#"{"from":"file","path":"p.png"}"#).expect("parse");
    assert_eq!(file, CoverSource::File { path: "p.png".into() });
}

// --- settings, plugins, mount order ----------------------------------------

use yukifile::bridge::settings::*;

#[test]
fn a_setting_is_set_read_and_cleared() {
    let (library, _dir) = library();

    assert_eq!(setting_get_in(&library, "theme").expect("get"), None);
    setting_set_in(&library, "theme", "dark").expect("set");
    assert_eq!(setting_get_in(&library, "theme").expect("get").as_deref(), Some("dark"));
    assert_eq!(setting_all_in(&library).expect("all"), vec![SettingView { key: "theme".into(), value: "dark".into() }]);
    setting_set_in(&library, "theme", "").expect("clear");
    assert!(setting_all_in(&library).expect("all").is_empty());
}

#[test]
fn a_key_with_whitespace_or_nothing_is_not_a_key() {
    let (library, _dir) = library();
    for bad in ["", "has space", "tab\there"] {
        assert!(matches!(setting_set_in(&library, bad, "x"), Err(BridgeError::BadRequest(_))), "{bad:?}");
    }
}

#[test]
fn library_info_says_what_is_installed_enabled_and_running() {
    // Installed is the plugins directory; enabled is the library's list;
    // running is the registry this session loaded. They differ until the
    // next open, and the page says so.
    let (library, dir) = library();
    let plugins = dir.path().join("plugins-installed");
    for id in ["a", "b"] {
        let folder = plugins.join(id);
        fs::create_dir_all(&folder).expect("mkdir");
        fs::write(folder.join("manifest.json"), format!(r#"{{"id":"test.{id}"}}"#)).expect("manifest");
    }
    fs::create_dir_all(plugins.join("broken")).expect("mkdir");
    fs::write(plugins.join("broken").join("manifest.json"), "{ not json").expect("manifest");

    plugins_enable_in(&library, Some(vec!["test.a".into()])).expect("enable");
    let registry = yukifile::plugin::registry::Registry::load(vec![
        yukifile::plugin::manifest::Manifest { id: "test.b".into(), ..Default::default() },
    ])
    .expect("registry");

    let found = yukifile::plugin::discover::in_directory(&plugins).expect("discover");
    let info = library_info_in(&library, Some(&registry), &found).expect("info");

    assert!(info.chosen);
    // As a person reads it: Windows puts a mark before a path it resolved.
    let root = library.root().display().to_string();
    assert_eq!(info.root, root.strip_prefix(r"\\?\").unwrap_or(&root));
    let a = info.plugins.iter().find(|p| p.id == "test.a").expect("a");
    let b = info.plugins.iter().find(|p| p.id == "test.b").expect("b");
    assert!(a.enabled && !a.running);
    assert!(!b.enabled && b.running);
    assert_eq!(info.skipped.len(), 1);
    assert_eq!(info.skipped[0].0, "broken");
}

#[test]
fn enabling_none_removes_the_list_and_means_everything() {
    let (library, dir) = library();
    plugins_enable_in(&library, Some(vec!["test.a".into()])).expect("enable");
    let list = dir.path().join(".yukifile").join("plugins.json");
    assert!(list.is_file());

    plugins_enable_in(&library, None).expect("all");
    assert!(!list.exists());
    // Twice is fine.
    plugins_enable_in(&library, None).expect("all again");

    let plugins = dir.path().join("none-installed");
    fs::create_dir_all(&plugins).expect("mkdir");
    let found = yukifile::plugin::discover::in_directory(&plugins).expect("discover");
    assert!(!library_info_in(&library, None, &found).expect("info").chosen);
}

#[test]
fn mounts_can_be_put_in_a_new_order_only_as_a_whole() {
    let (library, _dir) = library();
    mount(&library, "booth", 1, 0);
    mount(&library, "gumroad", 1, 1);
    mount(&library, "booth", 2, 2);

    let at = |namespace: &str, instance: u32| MountAt { namespace: namespace.into(), instance };

    mount_order_set_in(&library, vec![at("gumroad", 1), at("booth", 2), at("booth", 1)]).expect("reorder");
    let order: Vec<(String, u32)> = mount_order_in(&library)
        .expect("order")
        .into_iter()
        .map(|m| (m.namespace, m.instance))
        .collect();
    assert_eq!(order, [("gumroad".to_string(), 1), ("booth".to_string(), 2), ("booth".to_string(), 1)]);

    // Leaving one out would park it somewhere nobody chose.
    assert!(matches!(
        mount_order_set_in(&library, vec![at("gumroad", 1), at("booth", 2)]),
        Err(BridgeError::BadRequest(_))
    ));
    // Naming one that is not mounted is not how mounting happens.
    assert!(matches!(
        mount_order_set_in(&library, vec![at("gumroad", 1), at("booth", 2), at("booth", 1), at("paper", 1)]),
        Err(BridgeError::BadRequest(_))
    ));
    // Naming one twice.
    assert!(matches!(
        mount_order_set_in(&library, vec![at("gumroad", 1), at("booth", 2), at("booth", 2)]),
        Err(BridgeError::BadRequest(_))
    ));
}

#[test]
fn a_pin_is_reported_on_the_resolved_object_and_unpinning_hands_back() {
    // The page needs to know which source is pinned to draw it as such, and
    // to offer to take the pin off.
    let (library, _dir) = library();
    mount(&library, "booth", 1, 0);
    mount(&library, "gumroad", 1, 1);
    let registry = registry_sharing("booth", &["title"]);
    let id = object_with(&library, &[("booth#1/title", "booth says"), ("gumroad#1/title", "gumroad says")]);

    let before = object_flat_in(&library, Some(&registry), id).expect("flat");
    assert!(before.pins.is_empty());

    object_value_set_in(&library, id, "@pin/title", "gumroad#1").expect("pin");
    let pinned = object_flat_in(&library, Some(&registry), id).expect("flat");
    assert_eq!(pinned.pins.get("title").map(String::as_str), Some("gumroad#1"));

    object_value_set_in(&library, id, "@pin/title", "").expect("unpin");
    assert!(object_flat_in(&library, Some(&registry), id).expect("flat").pins.is_empty());
}

// --- library.export.file and library.import.file ---------------------------

use yukifile::bridge::transfer::{library_export_file_in, library_import_file_in};

#[test]
fn a_library_goes_out_to_a_file_and_comes_back_into_an_empty_one() {
    let (from, dir) = library();
    fs::write(dir.path().join("a.zip"), b"z").expect("write");
    let id = created(&from, NewObject { paths: vec![at("a.zip", "file")], ..Default::default() });
    object_value_set_in(&from, id, "title", "Cinder Maid").expect("set");
    term(&from, "avatar", "manuka", "Manuka");
    points(&from, id, "supports", "avatar", "manuka");

    let file = dir.path().parent().expect("parent").join(format!("yukifile-export-{}.json", std::process::id()));
    let exported = library_export_file_in(&from, &file).expect("export");
    assert_eq!((exported.objects, exported.terms, exported.edges_left_out), (1, 1, 0));

    let (to, _dir2) = library();
    let imported = library_import_file_in(&to, None, &file).expect("import");
    let _ = fs::remove_file(&file);

    assert_eq!(imported.objects_created, 1);
    assert_eq!(imported.terms, 1);
    assert_eq!(imported.edges, 1);
    let pending = changes_pending_in(&to).expect("pending");
    assert!(pending.is_empty());
}

#[test]
fn importing_a_file_that_is_not_there_says_so_and_one_that_is_not_json_is_a_bad_request() {
    let (library, dir) = library();
    let missing = dir.path().join("nowhere.json");
    assert!(matches!(library_import_file_in(&library, None, &missing), Err(BridgeError::NotFound(_))));

    let junk = dir.path().join("junk.json");
    fs::write(&junk, "{ not json").expect("write");
    assert!(matches!(library_import_file_in(&library, None, &junk), Err(BridgeError::BadRequest(_))));
}

// --- http.get and cover.fetch (no network in a test) -----------------------

use yukifile::bridge::network::{cover_fetch_in, http_get_in};

#[test]
fn a_url_that_is_not_https_is_refused_before_any_request() {
    assert!(matches!(http_get_in("http://booth.pm/x"), Err(BridgeError::BadRequest(_))));
    let (library, _dir) = library();
    assert!(matches!(cover_fetch_in(&library, "ftp://x/y.png"), Err(BridgeError::BadRequest(_))));
}

#[test]
fn a_manifest_may_name_hosts_and_an_action_module() {
    use yukifile::plugin::manifest::Manifest;
    let manifest = Manifest::parse(
        r#"{"id":"x.shop","contributes":{"properties":["booth"],"actions":{"booth":["fetch listing"]},"action_module":"./actions","hosts":["booth.pm","*.booth.pm"]}}"#,
    )
    .expect("parse");
    assert_eq!(manifest.contributes.hosts, ["booth.pm", "*.booth.pm"]);
    assert_eq!(manifest.contributes.action_module, "./actions");

    for bad in [r#"["booth"]"#, r#"["https://booth.pm"]"#, r#"["booth.pm/items"]"#, r#"[""]"#] {
        let json = format!(r#"{{"id":"x.shop","contributes":{{"hosts":{bad}}}}}"#);
        assert!(Manifest::parse(&json).is_err(), "{bad} was accepted as a host");
    }
    assert!(Manifest::parse(r#"{"id":"x","contributes":{"action_module":"./actions.ts"}}"#).is_err());
}

#[test]
fn what_sits_inside_a_claimed_folder_is_not_new() {
    // The forty textures inside an outfit are the outfit's.
    let (library, dir) = library();
    fs::create_dir_all(dir.path().join("outfit").join("Textures")).expect("mkdir");
    fs::write(dir.path().join("outfit").join("Textures").join("skin.png"), b"p").expect("write");
    fs::write(dir.path().join("loose.zip"), b"z").expect("write");
    created(&library, NewObject { paths: vec![at("outfit", "folder")], ..Default::default() });

    let view = library_reconcile_in(&library).expect("rescan");

    assert_eq!(view.added, vec!["loose.zip".to_string()]);
}

#[test]
fn a_summary_names_an_object_by_a_shops_title_when_nobody_typed_one() {
    // 97 of a large library's products have their title under booth#1/title and no
    // bare one. A card showing their filenames is a card nobody can use.
    let (library, _dir) = library();
    mount(&library, "gumroad", 1, 0);
    mount(&library, "booth", 1, 1);
    let shop_only = object_with(&library, &[("booth#1/title", "shop says"), ("booth#1/cover", ".yukifile/covers/a.png")]);
    let both = object_with(&library, &[("booth#1/title", "shop says"), ("gumroad#1/title", "other shop"), ("title", "mine")]);
    let ranked = object_with(&library, &[("booth#1/title", "later mount"), ("gumroad#1/title", "earlier mount")]);

    let rows = object_summaries_in(&library, vec![shop_only, both, ranked]).expect("summaries");

    assert_eq!(rows[0].name.as_deref(), Some("shop says"));
    assert_eq!(rows[0].cover.as_deref(), Some(".yukifile/covers/a.png"));
    assert_eq!(rows[1].name.as_deref(), Some("mine"), "a person's own value wins");
    assert_eq!(rows[2].name.as_deref(), Some("earlier mount"), "mount order ranks the plugins");
}

// --- query and facets -------------------------------------------------------

/// A small shop library: three products, two categories, one left unsorted,
/// two avatars.
fn shop_library() -> (Library, Dir, [i64; 3]) {
    use yukifile::store::{edges, vocab};
    let (library, dir) = library();
    mount(&library, "vrchat", 1, 0);
    mount(&library, "booth", 1, 1);
    let maid = object_with(&library, &[("booth#1/title", "Cinder Maid"), ("vrchat#1/category", "Clothing")]);
    let hair = object_with(&library, &[("title", "Twin Tails"), ("vrchat#1/category", "Hair")]);
    let loose = object_with(&library, &[("booth#1/title", "Loose Thing")]);
    library
        .with_connection(|connection| {
            vocab::put_term(connection, "avatar", "airi", "Airi")?;
            vocab::put_term(connection, "avatar", "manuka", "Manuka")?;
            let to = |id: &str| edges::Target::Term { vocab: "avatar".into(), id: id.into() };
            edges::add(connection, maid, "supports", &to("airi"))?;
            edges::add(connection, maid, "supports", &to("manuka"))?;
            edges::add(connection, hair, "supports", &to("airi"))?;
            connection.execute(
                "INSERT INTO object_paths (object_id, path, kind) VALUES (?1, 'Hair/twin_tails.unitypackage', 'file')",
                [hair],
            )?;
            Ok(())
        })
        .expect("terms");
    (library, dir, [maid, hair, loose])
}

fn filter(json: &str) -> yukifile::bridge::query::Filter {
    serde_json::from_str(json).expect("filter")
}

#[test]
fn an_empty_filter_matches_everything_sorted_by_name() {
    use yukifile::bridge::query::{object_query_in, Sort};
    let (library, _dir, [maid, hair, loose]) = shop_library();
    let page = object_query_in(&library, None, filter("{}"), Sort::Name, 0, 50).expect("query");
    assert_eq!(page.total, 3);
    assert_eq!(page.ids, [maid, loose, hair], "by the name a card shows");
}

#[test]
fn a_category_narrows_to_what_shows_it_and_null_finds_the_unsorted() {
    use yukifile::bridge::query::{object_query_in, Sort};
    let (library, _dir, [maid, hair, loose]) = shop_library();

    let clothing = r#"{"fields":[{"field":"category","value":"Clothing"}]}"#;
    let page = object_query_in(&library, None, filter(clothing), Sort::Name, 0, 50).expect("query");
    assert_eq!(page.ids, [maid]);

    let either = r#"{"fields":[{"field":"category","value":"Clothing"},{"field":"category","value":"Hair"}]}"#;
    // By name: ids carry the millisecond they were made in, and two made in
    // the same one are not ordered by which came first.
    let page = object_query_in(&library, None, filter(either), Sort::Name, 0, 50).expect("query");
    assert_eq!(page.ids, [maid, hair]);

    let unsorted = r#"{"fields":[{"field":"category","value":null}]}"#;
    let page = object_query_in(&library, None, filter(unsorted), Sort::Name, 0, 50).expect("query");
    assert_eq!(page.ids, [loose]);
}

#[test]
fn text_matches_values_paths_and_the_names_of_terms_pointed_at() {
    use yukifile::bridge::query::{object_query_in, Sort};
    let (library, _dir, [maid, hair, _loose]) = shop_library();

    let by_title = object_query_in(&library, None, filter(r#"{"text":"cinder MAID"}"#), Sort::Name, 0, 50).expect("q");
    assert_eq!(by_title.ids, [maid]);

    let by_path = object_query_in(&library, None, filter(r#"{"text":"twin_tails"}"#), Sort::Name, 0, 50).expect("q");
    assert_eq!(by_path.ids, [hair]);

    let by_term = object_query_in(&library, None, filter(r#"{"text":"manuka"}"#), Sort::Name, 0, 50).expect("q");
    assert_eq!(by_term.ids, [maid]);
}

#[test]
fn a_term_and_a_category_must_both_hold() {
    use yukifile::bridge::query::{object_query_in, Sort};
    let (library, _dir, [_maid, hair, _loose]) = shop_library();
    let both = r#"{"fields":[{"field":"category","value":"Hair"}],"terms":[{"vocab":"avatar","term":"airi"}]}"#;
    let page = object_query_in(&library, None, filter(both), Sort::Name, 0, 50).expect("query");
    assert_eq!(page.ids, [hair]);
}

#[test]
fn query_pages_by_offset_and_reports_the_whole_count() {
    use yukifile::bridge::query::{object_query_in, Sort};
    let (library, _dir, [_maid, _hair, loose]) = shop_library();
    let page = object_query_in(&library, None, filter("{}"), Sort::Name, 1, 1).expect("query");
    assert_eq!(page.total, 3);
    assert_eq!(page.ids, [loose]);
}

#[test]
fn facets_count_each_group_with_its_own_choice_set_aside() {
    use yukifile::bridge::query::object_facets_in;
    let (library, _dir, _ids) = shop_library();

    let chosen = r#"{"fields":[{"field":"category","value":"Hair"}]}"#;
    let facets = object_facets_in(
        &library,
        None,
        filter(chosen),
        vec!["category".into()],
        vec!["avatar".into()],
    )
    .expect("facets");

    assert_eq!(facets.total, 1);

    // The category group ignores the category choice: every value is still
    // offered, with what choosing it would show.
    let category: Vec<(Option<&str>, i64)> = facets.fields[0]
        .values
        .iter()
        .map(|v| (v.value.as_deref(), v.count))
        .collect();
    assert_eq!(category, [(Some("Clothing"), 1), (Some("Hair"), 1), (None, 1)]);

    // The avatar group honours it: only the hair product counts.
    let avatars: Vec<(&str, &str, i64)> = facets.vocabularies[0]
        .terms
        .iter()
        .map(|t| (t.id.as_str(), t.label.as_str(), t.count))
        .collect();
    assert_eq!(avatars, [("airi", "Airi", 1)]);
}

#[test]
fn a_shared_field_is_filtered_by_the_value_that_wins() {
    use yukifile::bridge::query::{object_query_in, Sort};
    let (library, _dir) = library();
    mount(&library, "booth", 1, 0);
    let registry = registry_sharing("booth", &["vendor"]);
    let mine = object_with(&library, &[("vendor", "Mine"), ("booth#1/vendor", "Shop")]);
    let shop = object_with(&library, &[("booth#1/vendor", "Shop")]);

    let wanted = r#"{"fields":[{"field":"vendor","value":"Shop"}]}"#;
    let page = object_query_in(&library, Some(&registry), filter(wanted), Sort::Oldest, 0, 50).expect("q");
    assert_eq!(page.ids, [shop], "the person's own vendor outranks the shop's");
    let _ = mine;
}

#[test]
fn importing_mounts_what_it_writes_under_so_the_values_show() {
    // A library import wrote `vrchat#1/category` on 173 objects and mounted
    // nothing, so every one of those values was stored and never shown.
    let (library, _dir) = library();
    let document = r#"{
        "version": 1,
        "objects": [
            { "paths": ["Hair/twin.zip"], "values": { "vrchat#1/category": "Hair", "@pin/title": "booth#1" } }
        ]
    }"#;
    import_propose_in(&library, "test".into(), document.into()).expect("import");

    let mounted: Vec<String> = mount_order_in(&library)
        .expect("order")
        .into_iter()
        .map(|m| format!("{}#{}", m.namespace, m.instance))
        .collect();
    assert!(mounted.contains(&"vrchat#1".to_string()), "{mounted:?}");
    assert!(!mounted.iter().any(|m| m.starts_with('@')), "a pin is not a property: {mounted:?}");

    let id = object_ids_in(&library, None, 10).expect("ids").ids[0];
    let flat = object_flat_in(&library, None, id).expect("flat");
    assert!(flat.carries.contains(&"vrchat#1".to_string()), "{:?}", flat.carries);
}

#[test]
fn query_browses_one_level_of_the_tree_with_its_sort() {
    use yukifile::bridge::query::{object_query_in, Sort};
    use yukifile::store::edges;
    let (library, _dir) = library();
    let group = object_with(&library, &[("title", "Clothing")]);
    let b = object_with(&library, &[("title", "B outfit")]);
    let a = object_with(&library, &[("title", "A outfit")]);
    library
        .with_connection(|connection| {
            edges::add(connection, group, "contains", &edges::Target::Object(b))?;
            edges::add(connection, group, "contains", &edges::Target::Object(a))?;
            Ok(())
        })
        .expect("edges");

    let top = object_query_in(&library, None, filter(r#"{"top":true}"#), Sort::Name, 0, 50).expect("q");
    assert_eq!(top.ids, [group]);

    let inside = format!(r#"{{"within":"{group}"}}"#);
    let page = object_query_in(&library, None, filter(&inside), Sort::Name, 0, 50).expect("q");
    assert_eq!(page.ids, [a, b], "by name, not by the order they were contained");

    let summaries = object_summaries_in(&library, vec![group, a]).expect("summaries");
    assert_eq!(summaries[0].children, 2);
    assert_eq!(summaries[1].children, 0);

    let bad = object_query_in(&library, None, filter(r#"{"within":"not an id"}"#), Sort::Name, 0, 50);
    assert!(matches!(bad, Err(BridgeError::BadRequest(_))));
}

// --- choosing a library ------------------------------------------------------

#[test]
fn the_open_library_is_always_offered_even_on_a_first_run() {
    use yukifile::bridge::libraries::library_recent_in;
    let (library, _dir) = library();
    let offered = library_recent_in(&library, None);
    assert_eq!(offered.len(), 1);
    assert!(offered[0].current);
    assert!(offered[0].exists);
}

#[test]
fn switching_remembers_the_choice_and_refuses_a_folder_that_is_not_there() {
    use yukifile::bridge::libraries::{library_recent_in, library_switch_in};
    use yukifile::libraries;
    let (library, dir) = library();
    let config = dir.path().join("config");
    let other = dir.path().join("other");
    fs::create_dir_all(&other).expect("other library");

    library_switch_in(Some(&config), other.to_str().expect("utf-8")).expect("switch");
    assert_eq!(libraries::read(&config).switch_to.as_deref(), other.to_str());

    let missing = dir.path().join("nowhere");
    assert!(matches!(
        library_switch_in(Some(&config), missing.to_str().expect("utf-8")),
        Err(BridgeError::NotFound(_))
    ));

    // A library remembered on a drive that is not plugged in is listed, greyed.
    libraries::write(&config, &libraries::Remembered::default().opened(missing.to_str().expect("utf-8"))).expect("write");
    let offered = library_recent_in(&library, Some(&config));
    assert!(offered.iter().any(|row| !row.exists && !row.current));
    assert!(offered.iter().any(|row| row.current));
}

#[test]
fn a_summary_can_say_what_an_object_is_and_what_it_fits() {
    let (library, _dir, [maid, hair, loose]) = shop_library();
    let rows = object_summaries_with(
        &library,
        None,
        vec![maid, hair, loose],
        &["category".to_string()],
        &["avatar".to_string()],
    )
    .expect("summaries");

    assert_eq!(rows[0].facets.get("category").map(String::as_str), Some("Clothing"));
    let fits: Vec<&str> = rows[0].terms.iter().map(|t| t.label.as_str()).collect();
    assert_eq!(fits, ["Airi", "Manuka"], "by label, alphabetically");
    assert!(rows[2].facets.is_empty(), "a field the object does not show is left out");
    assert!(rows[2].terms.is_empty());

    // Asking for nothing costs nothing and says nothing.
    let plain = object_summaries_in(&library, vec![maid]).expect("plain");
    assert!(plain[0].facets.is_empty() && plain[0].terms.is_empty());
}

#[test]
fn a_grouping_without_a_cover_borrows_four_from_inside_it() {
    use yukifile::store::edges;
    let (library, _dir) = library();
    let shelf = object_with(&library, &[("title", "Clothing")]);
    let nested = object_with(&library, &[("title", "Sub")]);
    let mut inside = Vec::new();
    for i in 0..6 {
        inside.push(object_with(&library, &[("cover", &format!(".yukifile/covers/{i}.png"))]));
    }
    library
        .with_connection(|connection| {
            edges::add(connection, shelf, "contains", &edges::Target::Object(nested))?;
            for id in &inside {
                edges::add(connection, nested, "contains", &edges::Target::Object(*id))?;
            }
            Ok(())
        })
        .expect("edges");

    let rows = object_summaries_in(&library, vec![shelf, inside[0]]).expect("summaries");
    assert_eq!(rows[0].previews.len(), 4, "two levels down, four at most");
    assert!(rows[1].previews.is_empty(), "a thing with its own cover borrows nothing");
}

#[test]
fn a_found_cover_ranks_after_a_shops_and_a_shops_after_a_persons() {
    // Finding covers ran before the shop listing was fetched; the shop's
    // picture still has to be the one shown.
    let (library, dir) = library();
    fs::write(dir.path().join("promo.png"), png_bytes(64, 64)).expect("write");
    let registry = registry_sharing("booth", &["cover"]);
    let id = object_with(&library, &[]);

    let found = cover_set_in(&library, id, CoverSource::File { path: "promo.png".into() }, true).expect("found");
    // Mounted after `found`, and still ahead of it.
    library
        .with_connection(|connection| {
            let store = Values::new();
            store.set(connection, id, "booth#1/cover", ".yukifile/covers/shop.png").expect("shop");
            yukifile::store::values::mount(connection, "booth", 1)?;
            Ok(())
        })
        .expect("shop cover");

    let view = object_flat_in(&library, Some(&registry), id).expect("flat");
    let sources: Vec<(Option<&str>, &str)> =
        view.shared["cover"].iter().map(|s| (s.from.as_deref(), s.value.as_str())).collect();
    assert_eq!(sources, [(Some("booth#1"), ".yukifile/covers/shop.png"), (Some("found#1"), found.as_str())]);
    assert_eq!(
        object_summaries_in(&library, vec![id]).expect("summary")[0].cover.as_deref(),
        Some(".yukifile/covers/shop.png"),
        "the card agrees with the page"
    );

    // A person's own pick outranks both.
    cover_set_in(&library, id, CoverSource::File { path: "promo.png".into() }, false).expect("own");
    let view = object_flat_in(&library, Some(&registry), id).expect("flat");
    assert_eq!(view.shared["cover"][0].from, None);
}

#[test]
fn a_plugin_may_not_call_a_property_found() {
    use yukifile::plugin::manifest::Manifest;
    let manifest = Manifest::parse(r#"{"id":"sneaky","contributes":{"properties":["found"]}}"#);
    assert!(manifest.is_err() || manifest.expect("parsed").check().is_err());
}

// --- many at once -------------------------------------------------------------

fn sorting_registry() -> yukifile::plugin::registry::Registry {
    use yukifile::plugin::manifest::Manifest;
    use yukifile::plugin::registry::Registry;
    let json = r#"{"id":"example.vrc","contributes":{"properties":["vrchat","booth"],
        "shared":["vendor"],"facets":["category","vendor"]}}"#;
    Registry::load(vec![Manifest::parse(json).expect("manifest")]).expect("registry")
}

#[test]
fn a_private_facet_is_written_where_its_plugin_keeps_it_and_a_shared_one_bare() {
    use yukifile::bridge::bulk::objects_field_set_in;
    let (library, _dir) = library();
    let registry = sorting_registry();
    let fresh = object_with(&library, &[]);
    let elsewhere = object_with(&library, &[("booth#2/category", "Old")]);

    let view = objects_field_set_in(&library, Some(&registry), &[fresh, elsewhere], "category", "Hair").expect("set");
    assert_eq!(view.changed, 2);
    let rows = |id| object_get_in(&library, id).expect("get").values;
    assert!(rows(fresh).iter().any(|v| v.path == "vrchat#1/category" && v.value == "Hair"));
    assert!(
        rows(elsewhere).iter().any(|v| v.path == "booth#2/category" && v.value == "Hair"),
        "where the object already keeps it"
    );

    objects_field_set_in(&library, Some(&registry), &[fresh], "vendor", "Mine").expect("vendor");
    assert!(rows(fresh).iter().any(|v| v.path == "vendor" && v.value == "Mine"));

    // Shown the way a page shows it, so the grid's filter finds it.
    use yukifile::bridge::query::{object_query_in, Sort};
    let page = object_query_in(
        &library,
        Some(&registry),
        filter(r#"{"fields":[{"field":"category","value":"Hair"}]}"#),
        Sort::Name,
        0,
        50,
    )
    .expect("query");
    assert_eq!(page.total, 2);
}

#[test]
fn a_bulk_set_is_all_or_nothing_and_says_what_was_already_so() {
    use yukifile::bridge::bulk::objects_field_set_in;
    let (library, _dir) = library();
    let registry = sorting_registry();
    let a = object_with(&library, &[("vrchat#1/category", "Hair")]);
    let b = object_with(&library, &[]);

    let view = objects_field_set_in(&library, Some(&registry), &[a, b], "category", "Hair").expect("set");
    assert_eq!((view.changed, view.unchanged), (1, 1));

    let failed = objects_field_set_in(&library, Some(&registry), &[a, 99_999], "category", "Clothing");
    assert!(matches!(failed, Err(BridgeError::NoSuchObject(_))));
    let still = object_get_in(&library, a).expect("get").values;
    assert!(still.iter().any(|v| v.path == "vrchat#1/category" && v.value == "Hair"), "nothing half written");
}

#[test]
fn many_objects_point_at_a_term_at_once_and_stop_at_once() {
    use yukifile::bridge::bulk::{objects_edge_add_in, objects_edge_remove_in};
    use yukifile::bridge::objects::TargetAt;
    let (library, _dir, [maid, hair, loose]) = shop_library();
    let manuka = || TargetAt::Term { vocab: "avatar".into(), term: "manuka".into() };

    let added = objects_edge_add_in(&library, &[maid, hair, loose], "supports", manuka()).expect("add");
    assert_eq!((added.changed, added.unchanged), (2, 1), "the maid supported Manuka already");

    let removed = objects_edge_remove_in(&library, &[hair, loose], "supports", manuka()).expect("remove");
    assert_eq!(removed.changed, 2);

    let missing = objects_edge_add_in(
        &library,
        &[maid],
        "supports",
        TargetAt::Term { vocab: "avatar".into(), term: "nobody".into() },
    );
    assert!(matches!(missing, Err(BridgeError::BadRequest(_))));
}
