# bridge

Where `plugin::commands::ALLOWED` becomes callable code.

The allowlist names what a plugin may ask for. This module is the other half:
each row there has exactly one `#[tauri::command]` function here, and a test
fails if either side gains or loses one.

## Why annotations live only here

`tests/boundary.rs` originally refused `#[tauri::command]` anywhere in the
core, so that "what can a plugin do?" had one answer. Wiring commands has to
write that annotation somewhere, so the rule became narrower **and** stricter:

| before | now |
|--------|-----|
| no annotation anywhere under `src/` | annotations only under `src/bridge/` |
| — | the set of them must *equal* the allowlist |

Confining them is what makes the correspondence checkable — a set that can be
enumerated can be compared, one scattered across the tree cannot. Both
directions fail loudly:

- **listed, not implemented** — a documented capability that errors at runtime
- **implemented, not listed** — a capability nobody reviewed

`handler_name("object.get")` is `"object_get"`. The mapping is a `replace`,
not a table somebody maintains, so a command cannot be listed under one name
and implemented under another.

## Two lists, not one

`ALLOWED` is what plugins may call. `APP_ONLY` is what only the application
itself may call, reachable from its own UI and never from a plugin's `Api`.

The split was forced by a test rather than chosen in advance. `library.scan`
was written onto `ALLOWED` first, and `no_command_writes_directly` refused it:
a scan writes objects and paths without review, which the plugin surface
forbids. Routing a scan through change-set review is not the answer either — a
scan importing 1518 objects is not 1518 edits, and asking a person to approve
each would make the first run of the application its worst experience.

So the question is who is asking. `docs.yml` already draws this line for the
network: access happens when the user presses a button, and a plugin is not a
button. `APP_ONLY` is the same rule applied to the filesystem.

Both lists are checked the same way. Every `#[tauri::command]` must be on
exactly one of them, in both directions, and `commands.test.ts` additionally
asserts that no `APP_ONLY` command is reachable from `apiFor`.

| command          | list     | effect |
|------------------|----------|--------|
| `object.create`  | APP_ONLY | Write  |
| `object.forget`  | APP_ONLY | Write  |

`library.scan` was the first row here and is gone: deciding what counts as an
object turned out to be domain knowledge the core has none of, so the
capability stopped existing rather than moving lists. What sits here now is the
writing a person does through the application's own interface.

### Object ids cross as strings

Ids are 62 bits — time in the high bits so inserts land at the right of the
B-tree, randomness in the low so two machines can merge without colliding. A
JavaScript number holds 53.

Sent as a number, `3750587936530965241` arrives as `3750587936530965000`, and
the next lookup fails with "no such object". Nothing in that message points at
rounding, which is what made it worth fixing at the boundary rather than
documenting as a caveat.

So ids serialise as strings and commands take them as strings, parsing at the
edge. Narrowing the ids themselves would have traded a boundary detail for a
real constraint on the store.

## bridge::objects

`object_create_in(library, new)` · `object_forget_in(library, id)`

Making and unmaking objects on somebody's say-so. Separate from
`bridge::commands` because a read is a read and a write has to be atomic,
refusable, and reversible.

### What an object is comes from the person

`properties` is a list. An object is what its properties say it is, plural — a
PDF can be a paper and a VRChat asset at once, and each contributes its own
fields. The core attaches what it is handed and interprets none of the names.

Choosing a property also mounts it. Nothing draws a region for a property the
library does not mount, so the first object to be a paper would otherwise never
show its own form's values.

`paths` may be empty, which makes a grouping. That is a normal thing to make and
not a special case: an object with no location is one whose properties say what
it is, same as any other.

### Values arrive nested by property

```
values: { "paper": { "doi": "10.1000/x" } }   →   paper#1/doi
shared: { "title": "A paper" }                →   title
```

The core writes the namespaced path itself. A flat map would put the spelling of
`paper#1/doi` in the caller's hands, and a form returning a bare `doi` would land
in the shared field space — which is what property namespaces exist to prevent.
Values for a property the object was not given are refused rather than written
somewhere nothing draws.

A property name that is not one is refused by `store::carried`, which asks
`store::path::is_namespace`. `paper#1` with instance 1 would spell `paper#1#1`,
which parses as nothing: no region draws it and no skip list mentions it, since
that list is built from values and a property chosen with an empty form has
none.

### One transaction

A half-made object — properties attached, values missing — is worse than no
object, because nothing in the library says which half ran. A refused create
leaves the object count unchanged, which is asserted rather than assumed.

### Creating writes no history

`store::history` is written by `changes::apply`, when an accepted change set
overwrites a field that already held something. Creation writes only empty
fields, so there is nothing to record an old value for.

That matches what the architecture says about a scan importing 1518 objects:
"not 1518 edits; it is those fields existing for the first time." Editing an
object afterwards is a different question, and the command for it does not exist
yet.

### The path has to be there

`Library::resolve` canonicalises, which is what confines it, and a path that is
not on disk cannot be canonicalised. So adding one that is not there comes back
as `NotFound`.

That is the opposite of the import contract, deliberately: an import may describe
a library somebody is about to copy in, while a person clicking "add" is looking
at the thing. `kind` still comes from the caller, because the disk browser
already walked and knows.

A path another object holds comes back as `PathTaken` naming it. The raw failure
is `UNIQUE constraint failed: object_paths.path`, which would tell somebody
adding a folder that the database is broken.

### Forgetting

`object.forget` removes an object and everything hung on it, through one delete
and the schema's cascades. The files on disk are untouched — this manages what
it knows about things, not the things.

It exists because a library where every mistake is permanent is one nobody will
risk organising. Forgetting frees the path it held, so a mis-click can be redone
properly.

### Reading the disk runs off the main thread

A synchronous command runs on the main thread, which is the webview's thread:
a gzip over an 84 MB package or a walk of a 35 GB library froze the window for
as long as it took. `fs.walk`, `archive.list`, `unitypackage.list`, `hash.of`
and `import.propose` are `async` commands, which Tauri runs on its own
runtime. The bodies are still blocking code; what changed is which thread
blocks. A debug build is also several times slower at gzip than a release
build, which is worth knowing before meavelvetineg.

## bridge::changes

`changes_pending_in` · `changes_entries_in` · `changes_accept_in` ·
`changes_accept_additions_in` · `changes_accept_all_in` · `changes_apply_in`

Holding a review. Every rule — additions start accepted, a decided set stays
decided, a field that moved refuses to be overwritten — lives in
`changes::apply`; this module converts shapes and errors and holds the
transaction around `apply`. See [changes.md](changes.md) for the rules and
[review.md](review.md) for the screen.

Set and entry ids cross as numbers. They are row ids and small; object ids are
62-bit and cross as strings for the reason `views.rs` gives.

`ChangeError` converts into `BridgeError` in `error.rs`: `NoSuchSet`,
`NoSuchChange` and `AlreadyApplied` keep their id, and `Stale` keeps its four
fields so the frontend can point at the entry rather than say "something
moved".

### Changing an object

`object_value_set_in` · `object_property_add_in` · `object_property_remove_in`
· `object_edge_add_in` · `object_edge_remove_in` · `object_path_add_in` ·
`object_path_remove_in`

All `APP_ONLY`: a person changing an object is the review, and a plugin
changing one goes through `import.propose`. Until these existed the only edit
was creation, and `bridge.md` said so.

**Setting a value overwrites, and records history.** An import over "mine"
opens a change set; a person typing over "mine" means it. This is the first
writer of history outside `changes::apply`, and the only one that does it for
a single field. Setting what is already there records nothing: a history row
saying nothing happened would sit in the log forever.

A bare path (`title`) writes the bare field, which outranks every source —
that is what a person's own value means — and clearing it hands the field back
to mount order. A namespaced path (`vrchat#1/category`) mounts its property if
the library has not, for the reason creation mounts: a value under an unmounted
property waits in storage, invisible, and nobody typing one wants that.

`@import` is refused. It is the core's bookkeeping, and an edited import key
makes the next import of the same document create a duplicate. `@pin` is
allowed; a pin is a person's choice by definition.

**Properties, edges and locations record no history.** History is kept at
field level and none of those is a field; the architecture gives a scan the
same reading for locations. Removing a property keeps the values typed under
it, which is `store::carried`'s rule.

**An edge's target has to exist.** The table's foreign key would refuse a
missing term as "the database is broken"; naming the term is what lets the
person add it. The target crosses in the same tagged shape `object.edges`
sends out — `{ target: "term", vocab, term }` or `{ target: "object", id }` —
so a panel that read an edge can hand it back unchanged.

**A location is added by creation's rules** — on disk, and nobody else's —
moved whole with `object.path.move` (the same row under a new path, its size
and hash kept), and taken away only from the object that holds it. Taking it from another
would be a silent edit to an object nobody was looking at. An object left with
no location is a grouping, which is a normal thing to be.

## bridge::network

`http_get_in(url)` · `cover_fetch_in(library, url)`, `APP_ONLY` as `http.get`
and `cover.fetch`.

The application's one reach outside. One GET over HTTPS with a fifteen-second
timeout and an 8 MB cap, returning status and body as text; or a picture
fetched and stored as a cover, returning the path and writing no field. Never
a plugin's directly: `2026-10-24_the-network-is-lent-to-a-press.md` says how
the host lends both for the duration of a press.

## bridge::transfer

`library_export_file_in` · `library_import_file_in`

A library in and out of a file. Both take an absolute path: everything else
in the bridge confines paths to the root because a plugin names them, and
these take the one the operating system's dialog handed back, which the
person chose. That is why they are `APP_ONLY`, and why the dialogs live in
`invoke.ts`, the one door to the runtime, injected into the component that
uses them so it can be tested with a function that answers. The import is
`import_propose_in_with`, labelled by the file's name, so a document that
disagrees with a value somebody chose opens a change set. See
[contract.md](contract.md), *Export*.

## bridge::settings

`setting_get_in` · `setting_all_in` · `setting_set_in` · `library_info_in` ·
`plugins_enable_in` · `mount_order_set_in`

What a library has decided about itself; [settings.md](settings.md) has the
table and the page. `library_info_in` re-reads the plugins directory, which
only the binary knows the location of, so the binary manages a `PluginsDir`
beside the library and the registry. `object.flat` now also reports `pins`,
read from the `@pin` namespace, so a page can draw which source a field is
pinned to.

## bridge::covers

`cover_set_in(library, id, source)`, `APP_ONLY` as `cover.set`.

A person points at an image — a file in the library, a member of a zip, the
preview of an asset in a package — and the core reads the bytes, scales and
stores them (`commands::cover`), and writes the stored path to the object's
bare `cover` field through `object_value_set_in`, so the choice is recorded
in history like any other edit. The bytes never pass through a plugin, which
is the rule `2026-09-03_a-viewer-gets-a-url-not-bytes.md` sets. A shop's
cover will arrive by proposal once the core can fetch, under the shop's own
`booth#1/cover`.

The source is tagged — `{ from: "file" | "member" | "preview", … }` — and a
read is bounded at 64 MB, so a wrong click on a 4 GB member reads nothing.

## bridge::rescan

`library_reconcile_in(library)`, `APP_ONLY` as `library.reconcile`.

A plugin's scan only ever adds. Between scans a person moves a product into
another category, renames a folder, deletes a zip they unpacked, and the
library goes on saying the thing is where it was. `scan::reconcile` has told a
move from a delete plus an add since layer 2; this is the first thing a person
can press that reaches it.

**Applied:** moves proven by a hash on both sides, touches, removals. These are
facts about locations the library already claims. An object left with no
location is a grouping; forgetting it is the person's call.

**Reported, not applied:** paths nothing claims. What counts as an object is a
plugin's judgement, and the shell says so beside the count. A removal and an
addition sharing a basename are a *candidate*, drawn with a button: the person
knows whether they moved it, and 33 of a large library's products are a
folder and a zip sharing a stem. When the gone side carries a hash the found
side is hashed and the pair is tried again; most rows hold no hash, since
nothing computes them for a 35 GB library on its own, so most pairs stay
questions.

Confirming a candidate is `object.path.add` on the same object, which keeps
everything hung on it; the removal was applied when the candidate was
reported. A path inside a location the library already claims is part of that
thing and is not reported as new.


A move the rescan applies also moves the object between the folders that hold
it (`store::filing`), so the grid follows without another scan.

## bridge::files

A person changing the files themselves; [files.md](files.md) lists the
commands. Each one changes the disk and then the record, in that order, and
every path is resolved under the root first. All `APP_ONLY`.

## bridge::terms

`term_details_in` · `term_create_in` · `term_rename_in` · `term_alias_add_in` ·
`term_alias_remove_in` · `term_merge_in` · `term_forget_in`

Looking after a vocabulary; [term-page.md](term-page.md) says what each means.
A spelling belongs to one term, so giving a term another's is refused with
a sentence naming who has it. `term.details` is on the plugin list because
matching a file name needs the spellings; the rest are `APP_ONLY`.

## bridge::plugins

`plugin.install` · `plugin.remove` · `plugin.folder.open` · `app.restart`

What a machine has, where `plugins.enable` is what a library runs. Both take
effect at the next start.

## bridge::query

`object_query_in(library, registry, filter, sort, offset, limit)` and
`object_facets_in(library, registry, filter, fields, vocabularies)`, both on
the plugin allowlist as `object.query` and `object.facets`. What the grid's
sidebar narrows the library with, and the counts it draws beside each choice.

A filter has text, properties, field values and terms. Text is words that must
all appear, ignoring case, in an object's values, its locations or the labels
of the terms it points at, so typing `manuka` finds what supports Manuka.
Within a group the choices are alternatives, across groups they all apply. A
field value of `null` matches objects showing nothing under the field, which
is how a person finds what still needs sorting.

A field means the value the object page would show under that name: a pinned
source, the person's own value, else the first mount's. For a field no mounted
plugin shares, the first mount in mount order holding a private value of that
name. A facet tied to a namespaced path would tie the sidebar to one plugin's
instance numbering.

Which fields get counted is the plugins' call: a manifest's `facets` names
them. A group's counts are computed with that group's own choices set aside,
so the number beside an unticked category says what ticking it would add.

Both read the library in five queries and filter in memory. A filter has to
see every object before it can say how many match; a large library is 173
objects, and ten times that is still milliseconds. Paging is by offset, unlike
`object.ids`: a sort by name has no cursor an id could be.

Results are flat unless the filter says otherwise. `top` keeps what nothing
contains and `within` keeps what one object contains, one level down, which is
how the grid browses the tree a plugin's `contains` edges build with the same
sort it uses for results. Once anything else is chosen the grid leaves both
out: a match three groupings deep is as much a match as one at the top.

`object.summaries` carries `children`, how many objects each one contains, so
a card offers a way in only where there is something inside.

### Import mounts what it writes

`import.propose` mounts every namespace the document's values are written
under, as `object.value.set` always did. Before it did, a library import stored
`vrchat#1/category` on every product with nothing mounting `vrchat#1`, and
flattening skips an unmounted namespace as routine: the values were there and
never shown. Migration V6 mounts what existing libraries already store.

## bridge::bulk

`objects_field_set_in(library, registry, ids, field, value)`,
`objects_edge_add_in(library, ids, kind, target)` and
`objects_edge_remove_in`, on `APP_ONLY` as `objects.field.set`,
`objects.edge.add` and `objects.edge.remove`. One change to many objects, in
one transaction: all of them or none, reported as how many it changed and how
many already were so.

Where a field is written is decided per object (`path_for`). A field some
plugin shares is written bare, the person's own value. A field a plugin keeps
to itself, as the VRChat plugin keeps `category`, is written where the object
already holds it, else under the first property of the plugin naming it as a
facet, instance one: `vrchat#1/category`. Either way the object then shows the
value the grid's filter looks for. Value changes are recorded as one history
batch, so the change reads back as one thing a person did. A term target has
to exist, as for one object.

## bridge::library

`Library::new(root, connection)` · `resolve(path)` · `with_connection` ·
`with_connection_mut`

### Confining paths is the bridge's job, not the allowlist's

The list says `archive.list` and `hash.of` only read. What a list cannot say is
*what* they may read, and plugins are TypeScript passing strings. Without the
check here, "read-only" would mean read-only access to the whole disk through a
command whose stated reason is listing a zip.

Every path a plugin names is joined to the library root, **canonicalised**, and
refused unless the result is still under the root. Four things make that hold,
and each is one mutation away from being decorative:

| the check | what it catches |
|-----------|------------------|
| resolve before comparing | `sub/../../elsewhere`, and symlinks out |
| canonicalise the root too | otherwise the two sides are never comparable |
| `Path::starts_with`, not string | `library_other/` is not inside `library/` |
| refuse Windows prefixes early | `C:file` discards the root when joined |

The prefix check is the subtle one: containment would refuse `C:Windows`
anyway, once resolved. Refusing it earlier keeps the answer from depending on
whether the file exists — with only the late check, a missing target reports
`NotFound` and an existing one reports `OutsideLibrary`, and the difference
tells a plugin what sits on the user's other drives.

Refusals repeat the path the plugin sent, never the resolved one. A plugin has
no business learning where the library sits.

`with_connection_mut` is separate from `with_connection` because
`schema::in_transaction` needs `&mut Connection`, and handing every reader a
mutable borrow would let a read open a transaction by accident.

## bridge::error

`BridgeError` — one flat enum, `Serialize`.

Tauri requires a command's error to serialise. The core's error types do not,
and adding derives would push a serialization concern into `store` and
`commands`, which have no business knowing they are ever spoken to over IPC.
The bridge collapses them instead, so the dependency points one way.

Messages are written for a plugin author deciding what to do next — "the file
is not an archive" — not for tracing which layer noticed. They never carry the
underlying `io::Error` text, which names absolute paths on the user's disk.

## bridge::views

`ObjectView` · `ValueView` · `EdgeView` · `TermView` · `HistoryView` ·
`FlatObjectView` · `SourceView` · `RegionView` · `SkippedView`

The store's row types have no serde derives, deliberately. `store::Edge`
describes a row in a table; a column added for an index is not a change to what
plugins are told. Converting is more typing and one fewer coupling.

`ObjectView` returns values under their **stored** paths, not flattened.
Flattening is a separate question with its own mount order, and a panel
rendering its own property's region wants `booth#1/title` rather than a winner.

## bridge::commands

Thirteen functions, each thin: parse, call the core function that already does the
work, convert the result.

| command          | calls                    |
|------------------|--------------------------|
| `object.get`     | `values::Values::rows`   |
| `object.list`    | `values::Values::rows`   |
| `object.flat`    | `store::flatten::flatten`|
| `object.ids`     | `values::object_ids`     |
| `plugin.list`    | `Registry::plugins`      |
| `mount.order`    | `values::mount_order`    |
| `object.edges`   | `edges::from`            |
| `term.resolve`   | `vocab::resolve`         |
| `term.list`      | `vocab::terms`           |
| `archive.list`   | `commands::archive::list`|
| `hash.of`        | `commands::hash::of_path`|
| `history.of`     | `history::of_object`     |
| `import.propose` | `changes::build::import` |

None of them holds logic of its own. A second copy of a rule behind an IPC
boundary is a copy that drifts where nobody is testing it.

### object.flat resolves; object.get does not

`object.get` hands back values under their stored paths (`booth#1/title`).
`object.flat` hands back the resolved view: shared fields with every source
ranked, private fields grouped by the region that owns them.

Resolution runs here rather than in TypeScript because search, sort and export
all need the same answer, and two implementations of one rule drift apart. The
object page is only the first caller.

**Which fields are shared comes from the manifests.** `values::mount_order`
reads the mounts table, which holds no opinion about sharing -- it predates the
plugin host. `Registry::shared_fields` does hold that opinion, because each
manifest declares it. Joining the two in this command is what makes
`booth#1/title` a source for `title` rather than a field Booth keeps to itself.

Without a registry every field stays private. That is the safe reading of "no
manifest has said otherwise" rather than a degraded mode: a library running no
plugins has nothing that could be sharing a name.

Shared and private stay apart across the boundary. Merging them here and
splitting again in TypeScript by looking for a `/` would hand back a job
`flatten` already did.

A value under a property this library does not mount is **not** reported in
`skipped`. An object may carry values written by a plugin that is not
installed, and they wait in storage until it is; a permanent warning on healthy
objects is a warning nobody reads. Malformed paths and pins that cannot take
effect are reported, because those are defects.

### fs.walk stops where it is told

`fs_walk_in(library, under, depth)`. Paths come back **relative to `under`**:
walking `Clothing` reports `outfit.zip`, not `Clothing/outfit.zip`. A caller
descending a level at a time already knows where it is.

`depth` stops the descent rather than filtering the result, and the difference
is not academic. Measured on a large library:

| depth | entries | time   |
|-------|---------|--------|
| none  | 441     | 386 ms |
| 2     | 132     | 9.5 ms |
| 1     | 10      | 0.9 ms |

Rendering ten rows by reading four hundred and forty-one is a third of a second
of nothing happening. `None` still reads the whole tree, which is what a
scanning plugin needs and a browser does not.

A directory at the limit is **listed but not entered**, so a browser shows the
folder and can ask for its contents. Depth 0 reads nothing, which is the honest
reading of "no levels" and lets a caller pass a computed number without
special-casing zero.

### path.list says what is already recorded

`path_list_in(library)`. Every path the library holds an object at, with the
object that holds it, sorted by path. The disk browser lines a one-level walk
up against this to mark the rows that are recorded, and clicking a marked row
opens the object instead of offering to add it a second time.

The comparison itself is string work — a walk reports names relative to the
directory walked and the library stores paths from its root — and it lives in
`src/ui/disk.ts`, checked against the real library's shape. This command only
says what the library knows.

**The whole library at once, not one directory.** A browser steps through
directories faster than it changes the library, so one read held for the
session and refreshed when the library changes costs less than a query per
step. At 441 rows and at 1518 that is not a cost worth meavelvetineg; at a hundred
thousand this becomes a scoped query, and the shape of what crosses does not
change.

It is on the plugin list rather than `APP_ONLY` because it is a read, and a
scanning plugin has as good a reason to want it: proposing what is already
recorded is work the import then discards.

### term.objects is the reverse lookup

`term_objects_in(library, vocab, term)`: every object pointing at a term, with
the kind of each edge. One indexed query, which is what the edge table was
built for. An object with two kinds of edge to the term appears twice; the
kind is the difference between "supports" and "owned". A term that does not
exist lists nothing rather than refusing, so a page for it still draws.

`term_vocabularies_in` lists the vocabularies the library holds a term in,
from the terms table. The manifests say what a plugin draws; the table says
what an import brought, and a large library's avatars arrive the second way.

### Browsing is paged, and the cap is the bridge's

`object.ids` takes the last id seen rather than a page number: a number drifts
as objects are added, and a grid that skipped an object because one arrived
mid-scroll is wrong in a way nobody reports. Ordering is by id, because
anything a person would rather sort by is a value, and values are resolved
rather than stored in a column.

The limit is clamped here and not in the store. The store may read what it
likes; a plugin may not ask for a 1518-object library in one call. A limit of
zero is clamped up rather than honoured — a caller asking for nothing is asking
by mistake, and an empty page reads as "the library is empty".

`plugin.list` and `mount.order` exist because slot arbitration runs in the
frontend. The manifests are read from disk in Rust at startup and the mount
order lives in the database; neither is reachable from TypeScript otherwise.

`MountView` deliberately omits the `shared` list. Which fields are shared comes
from the manifests, which `plugin.list` already returned — sending it twice
would give the frontend two answers to keep in step.

`import.propose` is the only one that changes anything, and it does not decide
what lands: `changes::build::import` writes into empty fields and queues
anything that would overwrite an existing value as a change set for a person.
A plugin gets the same treatment as an AI import or another machine's export,
because they are the same kind of thing. The whole import runs in one
transaction.

`object.list` leaves out ids it cannot find rather than failing — a grid asking
for forty objects while one is being deleted should draw thirty-nine.
