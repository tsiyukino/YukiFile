//! The commands themselves.
//!
//! Every function here is one row of [`crate::plugin::commands::ALLOWED`] made
//! callable. They are thin on purpose: parse what the plugin sent, call the
//! core function that already does the work, convert the result into something
//! serialisable. No logic of its own, because the logic is in `store`,
//! `commands` and `changes` already, and a second copy behind an IPC boundary
//! is a copy that drifts where nobody is testing it.
//!
//! # Naming is mechanical
//!
//! `object.get` on the list is `object_get` here. The mapping is a `replace`,
//! not a table somebody maintains, so a command cannot be on the list under
//! one name and implemented under another.
//!
//! # Every path goes through the library
//!
//! Commands never touch a path a plugin sent. They call
//! [`Library::resolve`], which refuses anything landing outside the library
//! root. Without that, `hash.of` — a read-only command whose stated reason is
//! finding duplicates — would hash any file on the machine.

use std::collections::BTreeMap;

use tauri::State;

use crate::bridge::error::BridgeError;
use crate::bridge::views::{
    EdgeView, FlatObjectView, LocationView, HistoryView, ObjectView, RegionView, SkippedView,
    SourceView, TermView, ValueView,
};
use crate::bridge::Library;
use crate::changes;
use crate::commands::{archive, hash, scan};
use crate::scan::factual::Rules;
use crate::plugin::manifest::Manifest;
use crate::plugin::registry::Registry;
use crate::store::{edges, flatten, history, values, vocab};

/// One object's stored values.
#[tauri::command]
pub fn object_get(
    library: State<'_, Library>,
    id: String,
) -> Result<ObjectView, BridgeError> {
    object_get_in(&library, parse_id(&id)?)
}

/// One object's stored values.
pub fn object_get_in(library: &Library, id: i64) -> Result<ObjectView, BridgeError> {
    library.with_connection(|connection| {
        let store = values::Values::new();
        let rows = store
            .rows(connection, id)
            .map_err(|error| BridgeError::Storage(error.to_string()))?;

        // An object with no values is not the same as no object. Telling them
        // apart matters to a panel deciding between "nothing here yet" and
        // "this id is wrong".
        if rows.is_empty() && !object_exists(connection, id)? {
            return Err(BridgeError::NoSuchObject(id.to_string()));
        }

        Ok(ObjectView { id, values: rows.iter().map(ValueView::from).collect() })
    })
}

/// One object resolved into what to show.
///
/// `object.get` returns values under their stored paths; this returns them
/// resolved -- shared fields with every source ranked, private fields grouped
/// by the region that owns them.
///
/// Resolution runs here rather than in TypeScript because search, sort and
/// export all need the same answer, and two implementations of one rule drift
/// apart. The object page is only the first caller.
///
/// # Which fields are shared comes from the manifests
///
/// `values::mount_order` reads the mounts table, which holds no opinion about
/// sharing -- it predates the plugin host. The registry does hold that opinion,
/// because each manifest declares it. Joining the two here is what makes
/// `booth#1/title` a source for `title` instead of a field Booth keeps to
/// itself.
///
/// Without a registry every field stays private, which is the safe reading of
/// "no manifest has said otherwise" rather than a degraded mode: a library
/// running no plugins has nothing that could be sharing a name.
pub fn object_flat_in(
    library: &Library,
    registry: Option<&Registry>,
    id: i64,
) -> Result<FlatObjectView, BridgeError> {
    library.with_connection(|connection| {
        log::debug!("resolving object {id}");
        let store = values::Values::new();
        let rows = store
            .rows(connection, id)
            .map_err(|error| BridgeError::Storage(error.to_string()))?;

        if rows.is_empty() && !object_exists(connection, id)? {
            return Err(BridgeError::NoSuchObject(id.to_string()));
        }

        let order = crate::bridge::query::resolved_order(connection, registry)?;
        let mounts = values::mounts(&order);
        let view = flatten::flatten(&rows, &mounts);

        let located = crate::store::paths::located(connection, id)?;
        let locations = located
            .iter()
            .cloned()
            .map(|known| LocationView {
                path: known.path,
                kind: match known.kind {
                    crate::scan::walk::Kind::Folder => "folder".to_string(),
                    crate::scan::walk::Kind::File => "file".to_string(),
                },
                size: known.size,
            })
            .collect();

        let rules = rules_from(registry);
        let decided = crate::store::carried::of_object(connection, id)?;
        let carries = carries_of(&view, &located, &rules, &decided);

        let pins = rows
            .iter()
            .filter_map(|row| {
                let path = crate::store::path::ValuePath::parse(&row.path).ok()?;
                (path.namespace == Some(crate::store::path::PIN))
                    .then(|| (path.field.to_string(), row.value.clone()))
            })
            .collect();

        Ok(FlatObjectView {
            locations,
            carries: carries.into_iter().collect(),
            pins,
            ..as_flat_view(id, &view)
        })
    })
}

/// What an object carries.
///
/// Three places: what a person decided it is, what its locations observably
/// bring, and what values already mention. The first is the only one that
/// survives an empty form -- choosing a type and filling nothing in used to
/// leave an object carrying nothing, so the decision vanished along with its
/// panels and viewers.
///
/// Shared with the sidebar's filter, so "carries vrchat" means the same thing
/// on an object's page and in a count beside the word.
pub(crate) fn carries_of(
    view: &flatten::FlatView<'_>,
    located: &[crate::scan::reconcile::Known],
    rules: &Rules,
    decided: &[(String, u32)],
) -> std::collections::BTreeSet<String> {
    let mut carries: std::collections::BTreeSet<String> = view
        .plugin_mounts()
        .map(|(namespace, instance)| format!("{namespace}#{instance}"))
        .collect();

    for known in located {
        let entry = crate::scan::walk::Entry {
            path: known.path.clone(),
            kind: known.kind,
            size: known.size,
            mtime: known.mtime,
        };
        for property in rules.properties(&entry) {
            carries.insert(format!("{property}#1"));
        }
    }

    for (namespace, instance) in decided {
        carries.insert(format!("{namespace}#{instance}"));
    }
    carries
}

/// Turn a resolved view into what crosses the boundary.
fn as_flat_view(id: i64, view: &flatten::FlatView<'_>) -> FlatObjectView {
    let mut shared: BTreeMap<String, Vec<SourceView>> = BTreeMap::new();
    for field in view.fields() {
        let sources = view
            .sources(field)
            .iter()
            .map(|source| SourceView {
                value: source.value.to_string(),
                from: match source.origin {
                    flatten::Origin::Bare => None,
                    flatten::Origin::Mounted { namespace, instance } => {
                        Some(format!("{namespace}#{instance}"))
                    }
                },
            })
            .collect();
        shared.insert(field.to_string(), sources);
    }

    // Sorted, so two reads of one object agree about region order beyond what
    // mount order already fixes. A HashMap would hand back a different order
    // per run and make a diff of two pages meaningless.
    let mut regions: Vec<RegionView> = view
        .plugin_mounts()
        .map(|mount| RegionView {
            property: mount.0.to_string(),
            instance: mount.1,
            fields: view
                .plugin_fields(mount)
                .map(|(name, value)| (name.to_string(), value.to_string()))
                .collect(),
        })
        .collect();
    regions.sort_by(|a, b| (&a.property, a.instance).cmp(&(&b.property, b.instance)));

    let skipped = view
        .skipped()
        .iter()
        .filter_map(|skipped| {
            // NotMounted is routine: an object may carry values written by a
            // plugin that is not installed, and they wait in storage until it
            // is. Reporting it would put a permanent warning on healthy
            // objects, and a warning that is always there is one nobody reads.
            let reason = match &skipped.reason {
                flatten::SkipReason::NotMounted => return None,
                flatten::SkipReason::Malformed(error) => format!("malformed path: {error}"),
                flatten::SkipReason::PinNotMounted => {
                    "pinned to a source this library does not mount".to_string()
                }
                flatten::SkipReason::PinOnUnsharedField => {
                    "pinned on a field no mounted plugin shares".to_string()
                }
            };
            Some(SkippedView { path: skipped.path.to_string(), reason })
        })
        .collect();

    FlatObjectView {
        id,
        shared,
        regions,
        skipped,
        carries: Vec::new(),
        locations: Vec::new(),
        pins: BTreeMap::new(),
    }
}

/// A page of object ids, lowest first.
///
/// `after` is the last id the caller saw, so paging is by cursor rather than
/// by page number -- a number drifts as objects are added, and a grid that
/// skipped an object because one arrived mid-scroll would be wrong in a way
/// nobody reports.
pub fn object_ids_in(
    library: &Library,
    after: Option<i64>,
    limit: u32,
) -> Result<ObjectIdsView, BridgeError> {
    object_ids_scoped(library, after, limit, None)
}

/// A page of object ids, from the top of the tree or from inside one object.
///
/// `within` names an object and returns what it contains; without it the page
/// is the top level, meaning objects nothing contains.
///
/// A library of 1518 files is a handful of top folders and everything under
/// them. Listing all of it flat is what makes it impossible to organise, and
/// what "flat" meant before anything built a hierarchy.
pub fn object_ids_scoped(
    library: &Library,
    after: Option<i64>,
    limit: u32,
    within: Option<i64>,
) -> Result<ObjectIdsView, BridgeError> {
    // A caller asking for everything gets a page anyway. The cap is here and
    // not in the store because it is a boundary decision: the store is free to
    // read what it likes, a plugin is not.
    let limit = limit.clamp(1, 500);

    library.with_connection(|connection| {
        if let Some(parent) = within {
            let ids = values::contained_by(connection, parent)?;
            let total = ids.len() as i64;
            return Ok(ObjectIdsView { ids, total });
        }

        Ok(ObjectIdsView {
            ids: values::object_ids_where(connection, after, limit, true)?,
            total: values::top_level_count(connection)?,
        })
    })
}

/// A page of ids, and how many there are in total.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ObjectIdsView {
    #[serde(serialize_with = "crate::bridge::views::ids_as_strings::serialize")]
    pub ids: Vec<i64>,
    /// Every object in the library, so a caller knows whether it has them all.
    pub total: i64,
}

/// The manifests of every loaded plugin.
///
/// Slot arbitration runs in the frontend and needs them; they are read from
/// disk in Rust at startup. This is the only way across.
pub fn plugin_list_in(registry: Option<&Registry>) -> Vec<Manifest> {
    registry.map(|r| r.plugins().to_vec()).unwrap_or_default()
}

/// This library's mount order, lowest position first.
pub fn mount_order_in(library: &Library) -> Result<Vec<MountView>, BridgeError> {
    library.with_connection(|connection| {
        Ok(values::mount_order(connection)?
            .into_iter()
            .map(|row| MountView { namespace: row.namespace, instance: row.instance })
            .collect())
    })
}

/// One mounted property instance.
///
/// The `shared` list is deliberately absent: which fields are shared comes
/// from the manifests, which the caller already has from `plugin.list`.
/// Sending it twice would give the frontend two answers to keep in step.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct MountView {
    pub namespace: String,
    pub instance: u32,
}


/// Bring the library up to date with the disk.
///
/// No longer a command. Deciding what counts as an object is domain knowledge
/// -- one product in a VRChat library is a folder, in a library of papers it
/// is a file -- and `docs.yml` says the core has none. A plugin walks with
/// `fs.walk` and submits with `import.propose` instead.
///
/// Kept as a function because the tests that exercise it still describe how a
/// scan behaves, and because a scanning plugin needing Rust-side help would
/// start here rather than from nothing.
///
/// The whole scan runs in one transaction. Half a scan is a library whose
/// paths describe a disk that never existed.
pub fn library_scan_in(
    library: &Library,
    registry: Option<&Registry>,
) -> Result<ScanView, BridgeError> {
    // Which extensions bring which properties comes from the manifests. With
    // no plugins loaded every file is a `file` and nothing more, which is what
    // a scan should report rather than guessing on its own.
    let rules = rules_from(registry);

    let root = library.root().to_path_buf();

    library.with_connection_mut(|connection| {
        crate::store::schema::in_transaction(connection, |transaction| {
            let mut store = values::Values::new();
            let outcome = scan::run(transaction, &mut store, &root, &rules)
                .map_err(|error| BridgeError::Storage(error.to_string()))?;

            // What a scan did, in one line. This is the line worth having when
            // somebody reports that a folder did not show up: it says whether
            // the scan saw it at all.
            log::info!(
                "scanned {}: {} added, {} removed, {} moved, {} touched, {} candidates",
                root.display(),
                outcome.added,
                outcome.removed,
                outcome.moved,
                outcome.touched,
                outcome.candidates
            );
            for path in &outcome.unreadable {
                log::warn!("could not read {path}");
            }

            Ok(ScanView {
                added: outcome.added,
                removed: outcome.removed,
                moved: outcome.moved,
                touched: outcome.touched,
                objects_created: outcome.objects_created,
                candidates: outcome.candidates,
                unreadable: outcome.unreadable,
            })
        })
    })
}

/// The file-type rules the loaded plugins declare.
pub(crate) fn rules_from(registry: Option<&Registry>) -> Rules {
    let mut rules = Rules::new();
    let Some(registry) = registry else { return rules };

    for plugin in registry.plugins() {
        for (extension, properties) in &plugin.contributes.file_types {
            for property in properties {
                rules.add(extension, property);
            }
        }
    }
    rules
}

/// What a scan did.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ScanView {
    pub added: usize,
    pub removed: usize,
    pub moved: usize,
    pub touched: usize,
    pub objects_created: usize,
    /// Paths that might be moves, waiting on a hash to say.
    pub candidates: usize,
    /// Paths that could not be read. Reported rather than dropped: a folder
    /// the scan could not open is a hole in the library, not an absence.
    pub unreadable: Vec<String>,
}


/// A name and a path for each of a page of objects.
///
/// What a list needs, and only that. Resolving each object fully would read
/// every value and every mount for a row that shows one line of text.
///
/// The name is the object's title if it has one, and its filename otherwise.
/// Most objects have no title — a scan records where things are before anybody
/// names them — so the filename is the common case rather than the fallback.
pub fn object_summaries_in(
    library: &Library,
    ids: Vec<i64>,
) -> Result<Vec<SummaryView>, BridgeError> {
    object_summaries_with(library, None, ids, &[], &[])
}

/// Summaries that also say what each object is and what it points at.
///
/// `fields` are read the way a page shows them (`bridge::query`), and the
/// terms are those in `vocabularies` the object points at, by label. A card
/// that says `Clothing · OddmentWorks` and `Manuka, Airi +11` under its name
/// answers "what is this, and what does it fit" without being opened, which
/// is the question a grid of a thousand products exists to answer.
pub fn object_summaries_with(
    library: &Library,
    registry: Option<&Registry>,
    ids: Vec<i64>,
    fields: &[String],
    vocabularies: &[String],
) -> Result<Vec<SummaryView>, BridgeError> {
    library.with_connection(|connection| {
        let store = values::Values::new();
        let located = crate::store::paths::first_of_each(connection, &ids)?;
        let children = crate::store::edges::contained_counts(connection, &ids)?;
        let resolved = crate::bridge::query::resolved_order(connection, registry)?;
        let mounts = values::mounts(&resolved);
        let order: Vec<String> = resolved
            .iter()
            .map(|m| format!("{}#{}", m.namespace, m.instance))
            .collect();
        let mut labels: std::collections::HashMap<(String, String), String> =
            std::collections::HashMap::new();

        let mut summaries = Vec::with_capacity(ids.len());
        for id in ids {
            // Not a full resolution -- that is `object.flat`, with pins and
            // the manifests' shared lists -- but enough for a card: the bare
            // field when a person wrote one, else the first plugin's in mount
            // order. A grid of 174 products showing filenames because their
            // titles came from a shop is a grid nobody can use.
            let rows = store
                .rows(connection, id)
                .map_err(|error| BridgeError::Storage(error.to_string()))?;
            let title = card_field(&rows, "title", &order);
            let cover = card_field(&rows, "cover", &order);

            let (path, kind) = match located.get(&id) {
                Some((path, kind)) => (Some(path.clone()), Some(kind.clone())),
                None => (None, None),
            };

            let name = title.or_else(|| {
                path.as_deref()
                    .and_then(|p| p.rsplit('/').next())
                    .map(str::to_string)
            });

            let mut facets = BTreeMap::new();
            if !fields.is_empty() {
                let view = flatten::flatten(&rows, &mounts);
                for field in fields {
                    if let Some(value) = crate::bridge::query::shown(&view, &resolved, field) {
                        facets.insert(field.clone(), value);
                    }
                }
            }

            let mut terms = Vec::new();
            if !vocabularies.is_empty() {
                for edge in edges::from(connection, id, None)? {
                    let edges::Target::Term { vocab, id: term } = edge.target else { continue };
                    if !vocabularies.contains(&vocab) {
                        continue;
                    }
                    let key = (vocab.clone(), term.clone());
                    let label = match labels.get(&key) {
                        Some(label) => label.clone(),
                        None => {
                            let label = crate::store::vocab::term(connection, &vocab, &term)?
                                .map(|found| found.label)
                                .unwrap_or_else(|| term.clone());
                            labels.insert(key, label.clone());
                            label
                        }
                    };
                    if !terms.iter().any(|t: &TermLabelView| t.vocab == vocab && t.id == term) {
                        terms.push(TermLabelView { vocab, id: term, label });
                    }
                }
                terms.sort_by(|a, b| a.label.to_lowercase().cmp(&b.label.to_lowercase()));
            }

            let children = children.get(&id).copied().unwrap_or(0);
            let previews = if cover.is_none() && children > 0 {
                previews_inside(connection, &store, id, &order)?
            } else {
                Vec::new()
            };
            summaries.push(SummaryView { id, name, path, kind, cover, children, facets, terms, previews });
        }

        Ok(summaries)
    })
}

/// Up to four covers from what a grouping holds, for a card that has none of
/// its own.
///
/// A category folder is the first thing a person sees and the one card with
/// nothing to show; four of the covers inside it say what the shelf holds.
/// Breadth first and bounded: two levels down and sixty objects looked at at
/// most, so a grouping of thousands costs the same as one of ten.
fn previews_inside(
    connection: &rusqlite::Connection,
    store: &values::Values,
    grouping: i64,
    order: &[String],
) -> Result<Vec<String>, BridgeError> {
    const WANTED: usize = 4;
    const LOOKED: usize = 60;
    let mut found = Vec::new();
    let mut looked = 0;
    let mut level = vec![grouping];
    for _ in 0..2 {
        let mut next = Vec::new();
        for parent in level {
            for child in values::contained_by(connection, parent)? {
                if found.len() >= WANTED || looked >= LOOKED {
                    return Ok(found);
                }
                looked += 1;
                let rows = store
                    .rows(connection, child)
                    .map_err(|error| BridgeError::Storage(error.to_string()))?;
                match card_field(&rows, "cover", order) {
                    Some(cover) => found.push(cover),
                    None => next.push(child),
                }
            }
        }
        level = next;
    }
    Ok(found)
}

/// A field as a card shows it: the bare value, else the first mounted
/// plugin's, in mount order; a plugin's value under a mount the library does
/// not list comes last.
pub(crate) fn card_field(rows: &[crate::store::flatten::StoredValue], field: &str, order: &[String]) -> Option<String> {
    if let Some(bare) = rows.iter().find(|r| r.path == field) {
        return Some(bare.value.clone());
    }
    let suffix = format!("/{field}");
    let mut candidates: Vec<(usize, &str)> = rows
        .iter()
        .filter(|r| r.path.ends_with(&suffix) && !r.path.starts_with('@'))
        .map(|r| {
            let namespace = &r.path[..r.path.len() - suffix.len()];
            (order.iter().position(|m| m == namespace).unwrap_or(usize::MAX), r.value.as_str())
        })
        .collect();
    candidates.sort_by_key(|(rank, _)| *rank);
    candidates.first().map(|(_, value)| value.to_string())
}

/// One row in a list.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct SummaryView {
    #[serde(with = "crate::bridge::views::id_as_string")]
    pub id: i64,
    /// The title, or the filename, or nothing for an unnamed grouping.
    pub name: Option<String>,
    /// Its first location. Absent for a grouping.
    pub path: Option<String>,
    /// `file` or `folder`, when it has a location.
    pub kind: Option<String>,
    /// A stored cover's path, the person's own or the first plugin's in
    /// mount order. What a card draws.
    pub cover: Option<String>,
    /// How many objects this one contains. A card offers to open only what
    /// has something inside.
    pub children: i64,
    /// The fields asked for, as the object shows them. Absent ones are left
    /// out.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub facets: BTreeMap<String, String>,
    /// Terms in the vocabularies asked for that the object points at, by
    /// label, alphabetically.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub terms: Vec<TermLabelView>,
    /// For a grouping with no cover of its own, up to four covers from what
    /// it holds.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub previews: Vec<String>,
}

/// A term a summary points at.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct TermLabelView {
    pub vocab: String,
    pub id: String,
    pub label: String,
}


/// What is on disk under a path in the library.
///
/// Facts only: where an entry is, whether it is a file or a folder, how big,
/// when it changed. Nothing here decides what any of it means.
///
/// # Why this exists rather than a scan command
///
/// `docs.yml` says the core knows nothing about what it stores, and what
/// counts as an object is exactly that kind of knowledge. In a VRChat library
/// `Clothing/Amber Parlor Maid` is one product and the forty files inside it are
/// its contents; in a library of papers each PDF is its own object; in a
/// library of music the album folder is. Those are three different answers to
/// one question, and the core has no business preferring one.
///
/// So a plugin walks, decides, and submits through `import.propose` — the same
/// path an AI import or another machine's export takes. The core supplies the
/// observation and reviews the conclusion.
///
/// # Paths come back relative to `under`
///
/// Walking `Clothing` reports `outfit.zip`, not `Clothing/outfit.zip`. A caller
/// descending a level at a time already knows where it is and joining the two
/// is its business; returning the whole path would make the root case and the
/// descending case differ for no reason.
///
/// `depth` stops the walk rather than filtering its result. One directory in
/// a large library holds 281 entries, and rendering ten of them should not
/// read the other 271. `None` reads the whole tree, which is what a scanning
/// plugin needs.
pub fn fs_walk_in(
    library: &Library,
    under: Option<String>,
    depth: Option<u32>,
) -> Result<Vec<EntryView>, BridgeError> {
    // An empty argument means the library root. Anything else is resolved the
    // way every other path is, so a plugin cannot walk the disk.
    let root = match under.as_deref().filter(|path| !path.is_empty()) {
        Some(path) => library.resolve(path)?,
        None => library.root().to_path_buf(),
    };

    let walked = crate::scan::walk::to_depth(&root, depth);

    for trouble in &walked.trouble {
        log::warn!("cannot read {}", trouble.path.display());
    }

    Ok(walked
        .entries
        .iter()
        .filter(|entry| !entry.path.split('/').any(|segment| segment == ".yukifile"))
        .map(|entry| EntryView {
            path: entry.path.clone(),
            kind: match entry.kind {
                crate::scan::walk::Kind::Folder => "folder".to_string(),
                crate::scan::walk::Kind::File => "file".to_string(),
            },
            size: entry.size,
            mtime: entry.mtime,
        })
        .collect())
}

/// One entry on disk.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct EntryView {
    /// Relative to the walk root, with `/` separators on every platform.
    pub path: String,
    /// `file` or `folder`.
    pub kind: String,
    /// Size in bytes. Absent for a folder.
    pub size: Option<u64>,
    /// Seconds since the Unix epoch, when the filesystem reports one.
    pub mtime: Option<i64>,
}

/// Every path the library holds an object at, with the object that holds it.
///
/// A disk browser lines a listing up against this to say which rows are
/// already recorded, and to open the object behind one rather than offer to
/// add it a second time. The comparison itself is string work and lives in the
/// frontend; this only says what the library knows.
///
/// The whole library at once rather than one directory of it. A browser steps
/// through directories faster than it changes the library, so one read held
/// for the session costs less than a query per step -- and `object_paths` is
/// indexed by path, which is the one column this reads. The library this was
/// built on has 441 rows and the one it is for has 1518; at a hundred thousand
/// this becomes a scoped query, and the shape of what crosses does not change.
///
/// Sorted by path, which is the order the table keeps anyway and the order a
/// caller diffing two reads wants.
pub fn path_list_in(library: &Library) -> Result<Vec<PathView>, BridgeError> {
    library.with_connection(|connection| {
        Ok(crate::store::paths::known(connection)?
            .into_iter()
            .map(|known| PathView { path: known.path, object: known.object })
            .collect())
    })
}

/// One recorded location.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct PathView {
    /// Relative to the library root, with `/` separators.
    pub path: String,
    /// The object that holds it. A string for the same reason every other id
    /// is: 62 bits does not survive a JavaScript number.
    #[serde(with = "crate::bridge::views::id_as_string")]
    pub object: i64,
}


/// Several objects at once, for a column rendering across a page.
///
/// Missing ids are left out rather than failing the call: a grid asking for
/// forty objects while one is being deleted should draw thirty-nine, not
/// nothing.
pub fn object_list_in(
    library: &Library,
    ids: Vec<i64>,
) -> Result<Vec<ObjectView>, BridgeError> {
    library.with_connection(|connection| {
        let store = values::Values::new();
        let mut found = Vec::new();

        for id in ids {
            let rows = store
                .rows(connection, id)
                .map_err(|error| BridgeError::Storage(error.to_string()))?;
            if rows.is_empty() && !object_exists(connection, id)? {
                continue;
            }
            found.push(ObjectView { id, values: rows.iter().map(ValueView::from).collect() });
        }

        Ok(found)
    })
}

/// What an object requires, supports or contains.
pub fn object_edges_in(
    library: &Library,
    id: i64,
) -> Result<Vec<EdgeView>, BridgeError> {
    library.with_connection(|connection| {
        let found = edges::from(connection, id, None)?;
        Ok(found.iter().map(EdgeView::from).collect())
    })
}

/// Map a spelling to a term.
///
/// `桔梗`, `Kikyo` and `Kikyou` are one avatar, and a plugin reading filenames
/// needs the same answer the rest of the library uses.
pub fn term_resolve_in(
    library: &Library,
    vocab: String,
    surface: String,
) -> Result<Option<String>, BridgeError> {
    library.with_connection(|connection| Ok(vocab::resolve(connection, &vocab, &surface)?))
}

/// Everything one vocabulary holds.
pub fn term_list_in(
    library: &Library,
    vocab: String,
) -> Result<Vec<TermView>, BridgeError> {
    library.with_connection(|connection| {
        let found = vocab::terms(connection, &vocab)?;
        Ok(found.iter().map(TermView::from).collect())
    })
}

/// Every vocabulary the library holds a term in, sorted.
///
/// From the terms table, not the manifests: a large library's 73 avatars
/// arrive by import, and a pane that only listed what a plugin declared would
/// show nothing until the plugin that draws them is written.
pub fn term_vocabularies_in(library: &Library) -> Result<Vec<String>, BridgeError> {
    library.with_connection(|connection| Ok(vocab::vocabularies(connection)?))
}

/// Every object pointing at one term, with the kind of each edge.
///
/// The reverse lookup `architecture.md` built the edge table for: "what fits
/// Manuka?" is one indexed query. It answers from what the library holds,
/// which is the question worth asking -- a shop page lists every avatar a
/// product supports, and only some of those are owned.
///
/// An object pointing at the term twice, with two kinds, appears twice; the
/// kind is the difference between "supports" and "owned", and collapsing them
/// would lose it. A term that does not exist lists nothing rather than
/// refusing: a page for it still draws, saying so.
pub fn term_objects_in(
    library: &Library,
    vocab: String,
    term: String,
) -> Result<Vec<PointerView>, BridgeError> {
    library.with_connection(|connection| {
        let found = edges::to_term(connection, &vocab, &term, None)?;
        Ok(found
            .into_iter()
            .map(|edge| PointerView { object: edge.src, kind: edge.kind })
            .collect())
    })
}

/// One object pointing at a term.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct PointerView {
    #[serde(with = "crate::bridge::views::id_as_string")]
    pub object: i64,
    pub kind: String,
}

/// List an archive without unpacking it.
pub fn archive_list_in(
    library: &Library,
    path: String,
) -> Result<Vec<ArchiveMemberView>, BridgeError> {
    let resolved = library.resolve(&path)?;
    let listing =
        archive::list(&resolved).map_err(|error| BridgeError::from_archive(error, &path))?;

    Ok(listing.members.iter().map(ArchiveMemberView::from).collect())
}

/// List a Unity package, on disk or inside a zip.
///
/// `member` names an entry of the zip at `path`, as `archive.list` spelled
/// it; without it, `path` is the package itself. Both are confined the same
/// way every path is. The core matches no extension here: a caller hands it
/// something and it reads what is there, which is what keeps the boundary
/// test honest about the core knowing no file types.
pub fn unitypackage_list_in(
    library: &Library,
    path: String,
    member: Option<String>,
) -> Result<Vec<UnityAssetView>, BridgeError> {
    let resolved = library.resolve(&path)?;
    let package = match member.as_deref().filter(|m| !m.is_empty()) {
        Some(member) => crate::commands::unitypackage::list_within(&resolved, member),
        None => crate::commands::unitypackage::list(&resolved),
    }
    .map_err(|error| BridgeError::from_unity(error, &path))?;

    Ok(package
        .assets
        .into_iter()
        .map(|asset| UnityAssetView {
            guid: asset.guid,
            path: asset.path,
            size: asset.size,
            has_preview: asset.has_preview,
        })
        .collect())
}

/// One asset inside a Unity package.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct UnityAssetView {
    pub guid: String,
    /// The path inside the Unity project, with `/` separators.
    pub path: String,
    /// Absent for a folder asset.
    pub size: Option<u64>,
    pub has_preview: bool,
}

/// One entry inside an archive, as a plugin reads it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ArchiveMemberView {
    pub path: String,
    pub size: u64,
    pub compressed_size: u64,
    pub is_dir: bool,
    /// The stored name escapes the archive root. Nothing is extracted here, so
    /// it cannot overwrite anything today; it is reported because the name
    /// still reaches a screen.
    pub escapes_root: bool,
}

impl From<&archive::Member> for ArchiveMemberView {
    fn from(member: &archive::Member) -> Self {
        Self {
            path: member.path.clone(),
            size: member.size,
            compressed_size: member.compressed_size,
            is_dir: member.is_dir,
            escapes_root: member.escapes_root,
        }
    }
}

/// Hash a file or folder with the same function the core uses.
///
/// A plugin finding duplicates has to agree with the scanner about what a
/// duplicate is, which it cannot do by hashing things its own way.
pub fn hash_of_in(
    library: &Library,
        path: String,
) -> Result<String, BridgeError> {
    let resolved = library.resolve(&path)?;
    hash::of_path(&resolved).map_err(|error| BridgeError::from_io(error, &path))
}

/// What changed on an object, and when.
pub fn history_of_in(
    library: &Library,
    id: i64,
) -> Result<Vec<HistoryView>, BridgeError> {
    library.with_connection(|connection| {
        let records = history::of_object(connection, id)?;
        Ok(records.iter().map(HistoryView::from).collect())
    })
}

/// Submit a document.
///
/// The only command that changes anything. What fits into empty fields is
/// written; anything that would overwrite an existing value becomes a change
/// set for a person to review. That split is `changes::build::import`'s, not
/// this function's — a plugin gets the same treatment as an AI import or
/// another machine's export, because they are the same kind of thing.
///
/// The whole import runs in one transaction. Half an import is a library
/// describing something that never existed.
pub fn import_propose_in(
    library: &Library,
    label: String,
    document: String,
) -> Result<ProposalView, BridgeError> {
    import_propose_in_with(library, None, PROPOSED, label, document)
}

/// What a deed that began as a plugin's proposal is called.
pub(crate) const PROPOSED: &str = "import.propose";

/// Import, mounting whatever the imported paths observably carry.
///
/// Mounting is what makes a property's values readable: resolution drops
/// values under a property the library does not mount, and slot arbitration
/// only offers a panel or a viewer for a mounted one. The scan used to do this
/// while it created objects; now that a plugin creates them through an import,
/// this is where it has to happen or a `.pdf` arrives with no viewer.
///
/// The rules come from the manifests, so the core still holds the matching and
/// none of the extensions. Without a registry nothing is mounted beyond what
/// the document itself names, which is the honest reading of a library running
/// no plugins.
pub fn import_propose_in_with(
    library: &Library,
    registry: Option<&Registry>,
    kind: &str,
    label: String,
    document: String,
) -> Result<ProposalView, BridgeError> {
    let parsed: crate::contract::Document = serde_json::from_str(&document)
        .map_err(|error| BridgeError::BadRequest(format!("cannot read document: {error}")))?;

    library.act(kind, |transaction, note| {
        let mut store = values::Values::new();
        let outcome = changes::build::import(transaction, &mut store, &parsed, &label)
            .map_err(|error| BridgeError::BadRequest(error.to_string()))?;

        // Whatever the imported paths observably are. A `.pdf` that is not
        // mounted has no viewer, because slot arbitration runs over mount
        // order and an unmounted property is not in it.
        // And whatever the document writes under. A value under an
        // unmounted namespace is stored and never shown, which is what a
        // whole library import of `vrchat#1/category` turned out to be.
        for record in &parsed.objects {
            for written in record.values.keys() {
                let Ok(path) = crate::store::path::ValuePath::parse(written) else { continue };
                if let (Some(namespace), Some(instance)) = (path.namespace, path.instance) {
                    // `found` is reserved from plugins, not from being
                    // shown: an export carries finds and an import has to
                    // mount them to show them again.
                    if !crate::store::path::is_reserved(namespace)
                        || namespace == crate::store::path::FOUND
                    {
                        values::mount(transaction, namespace, instance)?;
                    }
                }
            }
        }

        let rules = rules_from(registry);
        for record in &parsed.objects {
            for path in &record.paths {
                let entry = crate::scan::walk::Entry {
                    path: path.clone(),
                    kind: if record.folders.contains(path) {
                        crate::scan::walk::Kind::Folder
                    } else {
                        crate::scan::walk::Kind::File
                    },
                    size: None,
                    mtime: None,
                };
                for property in rules.properties(&entry) {
                    values::mount(transaction, &property, 1)?;
                }
            }
        }

        note.say("label", label.as_str()).say("created", outcome.objects_created).say("written", outcome.written);
        // A plugin working through a library proposes one document per
        // listing or per file. To the person that is one thing they did.
        if let (PROPOSED, Some(source)) = (kind, &parsed.source) {
            note.join(source.split(':').next().unwrap_or_default());
        }
        Ok(ProposalView {
            written: outcome.written,
            unchanged: outcome.unchanged,
            objects_created: outcome.objects_created,
            terms: outcome.terms,
            edges: outcome.edges,
            pending: outcome.pending,
        })
    })
}

/// What an import did.
///
/// `pending` is the change set holding whatever could not be written without
/// overwriting a decision. `None` means nothing needs a person.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct ProposalView {
    pub written: usize,
    pub unchanged: usize,
    pub objects_created: usize,
    pub terms: usize,
    pub edges: usize,
    pub pending: Option<i64>,
}

// --- the Tauri surface -------------------------------------------------
//
// A synchronous command runs on the main thread, which is the webview's
// thread: a gzip over an 84 MB package or a walk of a 35 GB library freezes
// the window for as long as it takes. The commands that read the disk are
// `async`, which Tauri runs on its own runtime instead. The bodies are still
// blocking code; what changes is which thread blocks.
//
// Each of these unwraps `State` and calls the function above it. The split
// exists so the work is reachable from a test: a `State` cannot be built
// outside a running Tauri app, and a command that can only run inside one is
// a command whose failure paths are never exercised until a user finds them.

/// One object resolved into what to show.
#[tauri::command]
pub fn object_flat(
    library: State<'_, Library>,
    registry: State<'_, Registry>,
    id: String,
) -> Result<FlatObjectView, BridgeError> {
    object_flat_in(&library, Some(&registry), parse_id(&id)?)
}

/// A page of object ids.
#[tauri::command]
pub fn object_ids(
    library: State<'_, Library>,
    after: Option<String>,
    limit: u32,
    within: Option<String>,
) -> Result<ObjectIdsView, BridgeError> {
    let after = after.map(|id| parse_id(&id)).transpose()?;
    let within = within.map(|id| parse_id(&id)).transpose()?;
    object_ids_scoped(&library, after, limit, within)
}

/// The manifests of every loaded plugin.
#[tauri::command]
pub fn plugin_list(registry: State<'_, Registry>) -> Vec<Manifest> {
    plugin_list_in(Some(&registry))
}

/// This library's mount order.
#[tauri::command]
pub fn mount_order(library: State<'_, Library>) -> Result<Vec<MountView>, BridgeError> {
    mount_order_in(&library)
}



/// A name and a path for each of a page of objects.
#[tauri::command]
pub fn object_summaries(
    library: State<'_, Library>,
    registry: State<'_, Registry>,
    ids: Vec<String>,
    fields: Option<Vec<String>>,
    vocabularies: Option<Vec<String>>,
) -> Result<Vec<SummaryView>, BridgeError> {
    let parsed = ids.iter().map(|id| parse_id(id)).collect::<Result<Vec<_>, _>>()?;
    object_summaries_with(
        &library,
        Some(&registry),
        parsed,
        &fields.unwrap_or_default(),
        &vocabularies.unwrap_or_default(),
    )
}


/// A URL a viewer can render, for one file.
///
/// The plugin never sees the bytes. It is handed a URL the webview knows how
/// to fetch, and the data goes straight from disk into a `<canvas>`, an
/// `<img>` or a PDF renderer without passing through plugin JavaScript.
///
/// That distinction is the whole reason this is not `file.bytes`. A command
/// returning contents would let any installed plugin read every file in the
/// library, and a plugin that can read and can also call `import.propose` can
/// encode what it read into what it proposes. Reading plus any outbound
/// channel is an exfiltration channel.
///
/// # One file at a time
///
/// The asset protocol starts with an empty scope, and this grants exactly the
/// file asked for. A plugin cannot guess a URL for a file it never asked
/// about, because an ungranted path is refused by the protocol itself.
///
/// The grants accumulate for the life of the process: Tauri's scope has no
/// revoke, so a file viewed once stays reachable until the application
/// restarts. That is a real limit rather than a detail, and it is written
/// here instead of being left for somebody to discover.
#[tauri::command]
pub fn file_url<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    library: State<'_, Library>,
    path: String,
) -> Result<String, BridgeError> {
    use tauri::Manager;

    // The same confinement every other path goes through. Without it the
    // asset protocol would happily serve whatever the plugin named.
    let resolved = library.resolve(&path)?;

    app.asset_protocol_scope()
        .allow_file(&resolved)
        .map_err(|error| BridgeError::Unreadable(error.to_string()))?;

    log::debug!("granted asset access to {}", resolved.display());
    Ok(asset_url(&resolved))
}

/// The URL the webview fetches an allowed file from.
///
/// Split out so the two halves can be told apart: granting needs a running
/// app, spelling a URL does not. The spelling is what a viewer receives, so
/// it is the half worth a test.
pub fn asset_url(resolved: &std::path::Path) -> String {
    // Percent-encoded whole, separators included. A library path holds
    // spaces, `#` and `?` -- `.AMBERWAY/CLOTHS/Cinder Maid #2.pdf` is an
    // ordinary name -- and a `#` left raw truncates the URL at the fragment,
    // so the viewer would ask for a file whose name stops early.
    let encoded: String = plainly_written(resolved)
        .bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' => {
                (byte as char).to_string()
            }
            other => format!("%{other:02X}"),
        })
        .collect();

    format!("{ASSET_ORIGIN}/{encoded}")
}

/// Where the asset protocol answers.
///
/// A custom scheme on Windows is served over `http://<name>.localhost`; every
/// other platform registers the scheme itself. That is the webview's rule
/// rather than a preference -- nothing listens on `asset://localhost` there,
/// and a fetch to it fails at the connection instead of with a status, which
/// is the response of 0 a viewer reports rather than a 404.
#[cfg(windows)]
const ASSET_ORIGIN: &str = "http://asset.localhost";
#[cfg(not(windows))]
const ASSET_ORIGIN: &str = "asset://localhost";

/// A path spelled the way a URL should carry it.
///
/// `canonicalize` on Windows returns an extended-length path, and encoding
/// that whole thing gives a URL beginning with an encoded `\\?\`. Nothing
/// serves it.
///
/// Dropping the prefix is safe because the asset protocol canonicalizes what
/// it is asked for before matching it against the grant, so the plain spelling
/// resolves back to the prefixed one and the scope still recognises it.
/// Confinement already happened in `Library::resolve`; this only changes how
/// the result is written down.
fn plainly_written(path: &std::path::Path) -> String {
    let written = path.display().to_string();

    #[cfg(windows)]
    {
        // `\\?\UNC\server\share` is a network path, whose plain
        // spelling is `\\server\share` rather than the remainder alone.
        if let Some(rest) = written.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{rest}");
        }
        if let Some(rest) = written.strip_prefix(r"\\?\") {
            return rest.to_string();
        }
    }

    written
}


/// What is on disk under a path in the library.
#[tauri::command]
pub async fn fs_walk(
    library: State<'_, Library>,
    under: Option<String>,
    depth: Option<u32>,
) -> Result<Vec<EntryView>, BridgeError> {
    fs_walk_in(&library, under, depth)
}

/// Every path the library holds an object at.
#[tauri::command]
pub fn path_list(library: State<'_, Library>) -> Result<Vec<PathView>, BridgeError> {
    path_list_in(&library)
}


/// Several objects at once, for a column rendering across a page.
#[tauri::command]
pub fn object_list(
    library: State<'_, Library>,
    ids: Vec<String>,
) -> Result<Vec<ObjectView>, BridgeError> {
    let parsed = ids.iter().map(|id| parse_id(id)).collect::<Result<Vec<_>, _>>()?;
    object_list_in(&library, parsed)
}

/// What an object requires, supports or contains.
#[tauri::command]
pub fn object_edges(
    library: State<'_, Library>,
    id: String,
) -> Result<Vec<EdgeView>, BridgeError> {
    object_edges_in(&library, parse_id(&id)?)
}

/// Map a spelling to a term.
#[tauri::command]
pub fn term_resolve(
    library: State<'_, Library>,
    vocab: String,
    surface: String,
) -> Result<Option<String>, BridgeError> {
    term_resolve_in(&library, vocab, surface)
}

/// Everything one vocabulary holds.
#[tauri::command]
pub fn term_list(
    library: State<'_, Library>,
    vocab: String,
) -> Result<Vec<TermView>, BridgeError> {
    term_list_in(&library, vocab)
}

/// List an archive without unpacking it.
/// Every vocabulary the library holds.
#[tauri::command]
pub fn term_vocabularies(library: State<'_, Library>) -> Result<Vec<String>, BridgeError> {
    term_vocabularies_in(&library)
}

/// Every object pointing at a term.
#[tauri::command]
pub fn term_objects(
    library: State<'_, Library>,
    vocab: String,
    term: String,
) -> Result<Vec<PointerView>, BridgeError> {
    term_objects_in(&library, vocab, term)
}

/// List a Unity package, on disk or inside a zip.
#[tauri::command]
pub async fn unitypackage_list(
    library: State<'_, Library>,
    path: String,
    member: Option<String>,
) -> Result<Vec<UnityAssetView>, BridgeError> {
    unitypackage_list_in(&library, path, member)
}

#[tauri::command]
pub async fn archive_list(
    library: State<'_, Library>,
    path: String,
) -> Result<Vec<ArchiveMemberView>, BridgeError> {
    archive_list_in(&library, path)
}

/// Hash a file or folder with the same function the core uses.
#[tauri::command]
pub async fn hash_of(library: State<'_, Library>, path: String) -> Result<String, BridgeError> {
    hash_of_in(&library, path)
}

/// What changed on an object, and when.
#[tauri::command]
pub fn history_of(
    library: State<'_, Library>,
    id: String,
) -> Result<Vec<HistoryView>, BridgeError> {
    history_of_in(&library, parse_id(&id)?)
}

/// Submit a document.
#[tauri::command]
pub async fn import_propose(
    library: State<'_, Library>,
    registry: State<'_, Registry>,
    label: String,
    document: String,
) -> Result<ProposalView, BridgeError> {
    import_propose_in_with(&library, Some(&registry), PROPOSED, label, document)
}

/// Read an object id sent as a string.
///
/// Ids are 62 bits and JavaScript numbers hold 53, so they cross as text in
/// both directions. Parsing here rather than taking an `i64` parameter is the
/// point: an `i64` would arrive already rounded, and the lookup would fail
/// with "no such object" for a reason nothing in the message explains.
pub(crate) fn parse_id(id: &str) -> Result<i64, BridgeError> {
    id.parse()
        .map_err(|_| BridgeError::BadRequest(format!("{id:?} is not an object id")))
}

/// Whether an object row exists at all.
fn object_exists(
    connection: &rusqlite::Connection,
    id: i64,
) -> Result<bool, BridgeError> {
    let count: i64 = connection
        .query_row("SELECT count(*) FROM objects WHERE id = ?1", [id], |row| row.get(0))?;
    Ok(count > 0)
}
