# store

Objects, the values hung on them, the edges between them, and the vocabularies
those edges point at.

Eleven modules. `path` and `flatten` are pure — they take what they need as
arguments and touch no database, no filesystem and no clock. `schema` owns the
database, `id` owns the clock and the randomness, and `values`, `carried`,
`edges`, `vocab` and `history` read and write.

Three of them answer different questions about one object: `paths` says where it
lives, `values` what it holds, `carried` what it is. They change on different
schedules — a rescan rewrites locations, an import rewrites values, and only a
person changes what something is.

## store::paths

Where objects sit. `record`, `claim` and `forget` for one location,
`move_path` for a corrected one, `move_tree` and `forget_tree` for a folder and
all below it, and `object_at` for whose a path is. A path belongs to one
object; an object may have several.

## store::filing

`CONTAINS` · `refile(&conn, from, to)`

Which folder's object holds what moved. Called once the locations have moved,
all of them, so a folder and its files going together find each other at the new
place. Only an edge from the object at the old folder is taken away, so a
collection made by hand keeps its members.

## store::path

The syntax of a value path. Three shapes occur:

```text
title                  a bare field, entered by the user
booth#1/title          a field under one mounted property instance
vrchat.clothing/parts  a property whose type name contains a dot
```

### Reserved namespaces

`FS` · `PIN` · `IMPORT` · `RESERVED` · `is_reserved(namespace)`

The namespaces the core keeps: `fs` is the one core property
(`2026-09-02_core-properties.md`), `@pin` and `@import` are its own prefixes.

They live here rather than in the plugin layer because they are the core's own
schema, and because storage has to be able to refuse them without depending on
the plugin layer to have looked first. Three copies of this list existed across
`plugin::manifest`, `plugin::registry` and `store::flatten` before it was
collected here.

### `found`

`found` is reserved from plugins like `fs`, `@pin` and `@import`, but unlike
`@pin` and `@import` it is mounted and shown. It holds what the application
found by itself: today, covers picked from the pictures inside an object. It
shares `cover` without a manifest saying so (`bridge::query::resolved_order`),
and `values::mount_order` always sorts it after every plugin, whichever was
mounted first, so a guess from inside a folder never outranks a picture a shop
published. An import mounts it like a plugin's namespace, since an export
carries finds.

### `ValuePath<'a>`

A parsed path, borrowing from the input rather than allocating.

| field       | type                | meaning                                      |
|-------------|---------------------|----------------------------------------------|
| `namespace` | `Option<&'a str>`   | the owning property, `None` for a bare field |
| `instance`  | `Option<u32>`       | which mount, `None` for a bare field         |
| `field`     | `&'a str`           | the field name, never empty                  |

`ValuePath::parse(&'a str) -> Result<ValuePath<'a>, ParseError>`

`ValuePath::is_bare(&self) -> bool` — true when no property owns the value.

`impl Display` round-trips through `parse`, with one normalisation: a namespace
written without a counter is written back with one, so `booth/title` is stored
as `booth#1/title`. That matters beyond tidiness — the `values_` primary key is
`(object_id, field_path)`, and two spellings of one path would slip past it.

A dot binds tighter than the separator: `vrchat.clothing` is one namespace, not
a nested path.

### `MountRef<'a>`

A reference to one mounted property instance — `booth#1`, with no field. This
is what a pin holds, since a pin names a source rather than a value.

`MountRef::parse(&'a str) -> Result<MountRef<'a>, ParseError>`

`impl Display` writes the instance out, like `ValuePath`.

The two types do not parse each other's input: `MountRef::parse("booth#1/title")`
and `ValuePath::parse("booth#1")` both fail. They are different shapes and
conflating them silently drops data.

### `ParseError`

`Empty` · `TooManySegments` · `BadInstance` · `InstanceOnField` · `NotAName`

Implements `Display` and `std::error::Error`.

Namespaces and fields must be non-empty and free of whitespace. Without that
rule anything at all parses as a namespace, and a corrupt pin target reads as a
plugin nobody installed rather than as junk. `.` and `@` stay legal — property
type names contain dots (`vrchat.clothing`) and the reserved namespaces start
with `@` (`@pin`).

## store::flatten

Resolving one object's stored values into the sources for each field.

A product sold on two shops has three titles and all of them are true.
Resolution does not pick one and discard the rest; it returns the sources for a
field, best first. Anything needing a single value takes the first. Nothing is
named for winning, because nothing loses.

`flatten<'a>(values: &'a [StoredValue], mounts: &[Mount<'a>]) -> FlatView<'a>`

Mount order is an argument rather than configuration read inside, which keeps
the function pure. It ranks property **instances**, not property names — an
object carrying both `booth#1` and `booth#2` needs the two ranked — and it
belongs to the library, so the caller passes the order of the library being
read.

Empty values are dropped rather than ranked: a blank is the absence of a value,
not a source that happens to be short.

### The ranking

```
pinned source  <  bare field  <  first mount  <  second mount  <  ...
```

No two ranks may share a value. A tie hands the decision to whatever order the
database returned rows in, which is not a decision anyone made.

### Sharing

Fields do not compete by default. A `Mount` carries the `shared` list its plugin
declared, and only those fields join the sources for a bare name:

```rust
Mount { namespace: "booth", instance: 1, shared: &shared_fields }
```

`booth#1/title` becomes a source for `title`. `booth#1/item_id`, undeclared,
stays Booth's own: it is read through `flat.plugin_value(("booth", 1),
"item_id")` and never appears under `item_id`.

`shared` borrows `[String]` rather than `[&str]`: these come from a manifest
and from the database as owned strings, and borrowing `&str` would put a
conversion at every call site.

`Mount::isolated(namespace, instance)` builds a mount sharing nothing.

Grouping is implicit: two plugins declaring the same string contribute to the
same field, with no central registry.

### Pins

A pin overrides mount order for one field on one object:

```text
@pin/cover  =  "gumroad#1"
```

It reorders rather than discards — the other sources stay in the list, so the
detail page can still show them.

A pin that cannot act is reported through `skipped()` rather than ignored. A
pin is a deliberate write; accepting it, storing it and then never applying it
without a word is the same failure malformed paths used to have. Two ways it
can miss: the target plugin is gone (`PinNotMounted`), or the target is mounted
but does not share that field, so there is no ordering to override
(`PinOnUnsharedField`). Neither is deleted, so the choice returns when the
plugin does.

`PIN_NAMESPACE` is the reserved namespace (`@pin`). Pins never appear as fields
of their own in the result.

### `FlatView<'a>`

Shared fields and plugin-private fields are held apart rather than sharing one
key space. The framework's object page renders them differently — a shared
field is one row with its sources listed, a private field belongs inside its
plugin's region — and deciding which is which by looking for a `/` in a string
would hand back a job this module already did.

Shared fields, addressed by bare name:

| method            | returns                         | use                                |
|-------------------|---------------------------------|------------------------------------|
| `value(field)`    | `Option<&'a str>`               | the first value — search, sort, export |
| `primary(field)`  | `Option<&Source<'a>>`           | the first source, with its origin  |
| `sources(field)`  | `&[Source<'a>]`                 | every source, best first           |
| `fields()`        | `impl Iterator<Item = &'a str>` | shared fields that resolved        |

Private fields, addressed by the mount that owns them
(`MountKey<'a> = (&'a str, u32)`):

| method                        | returns                                  |
|-------------------------------|------------------------------------------|
| `plugin_value(mount, field)`  | `Option<&'a str>`                        |
| `plugin_fields(mount)`        | `impl Iterator<Item = (&'a str, &'a str)>` |
| `plugin_mounts()`             | `impl Iterator<Item = MountKey<'a>>`     |

And for both: `skipped()` returns what could not be placed, `is_empty()` is
true when neither kind resolved.

Keeping every source is what lets the frontend show the local title large with
the shop titles underneath, or offer whichever of two prices is lower, without a
second implementation of the ranking rule living over there.

### `Skipped<'a>` and `SkipReason`

`Skipped { path: &'a str, reason: SkipReason }`

| reason                  | meaning                                            |
|-------------------------|----------------------------------------------------|
| `NotMounted`            | routine — a plugin that is not installed wrote it   |
| `Malformed(ParseError)` | corruption — surface it                             |
| `PinNotMounted`         | a pin whose target plugin is gone                   |
| `PinOnUnsharedField`    | a pin on a field its target does not share          |

An unmounted property is expected: an object can carry values written by a
plugin that is not installed right now, and they must not surface as if they
were current. They stay in storage, so installing the plugin brings them back.

A malformed path is not expected. The import contract and plugins both write
that column, so nothing on the write side rules it out, and a caller that never
hears about it will never find the defect. Neither kind of skip stops the rest
of the object from resolving — one bad row must not take down a library view.

### Supporting types

| type            | shape                                                              |
|-----------------|--------------------------------------------------------------------|
| `StoredValue`   | `{ path: String, value: String }`, one `values_` row                |
| `Mount<'a>`     | `{ namespace, instance, shared: &[&str] }`, in mount order          |
| `Origin<'a>`    | `Bare` or `Mounted { namespace, instance }`                         |
| `Source<'a>`    | `{ value: &'a str, origin: Origin<'a> }`                            |

`Origin` is carried through so the UI can show that a title came from a shop
rather than from the user, and so change review can scope a diff to
`booth#1/price` rather than to the whole object.

## store::schema

The tables and their migrations. One library is one database file, so there is
no `libraries` table — mount order and everything else belongs to the library
the file is in.

`open(&Path) -> Result<Connection>` · `open_in_memory() -> Result<Connection>`

**Every connection goes through one of these.** `foreign_keys` is a
per-connection setting that SQLite does not store in the file, so a connection
opened any other way has no foreign keys and no cascades: rows pointing at
deleted objects simply stay. Setting it during migration is not enough, since
migration runs on one connection and the application then uses others.

`in_transaction(&mut Connection, |tx| ...) -> Result<T, E>`

Runs a group of writes that either all happen or none do. A change set is a
reviewable batch shaped like a pull request, and a pull request either merges or
does not — applying thirty-one field changes and having the seventeenth fail
must not leave the first sixteen behind, with a half-written batch in the
history that reads no differently from a complete one.

Every write in the store takes a `&Connection`, and `&Transaction` coerces to
one, so no module needs a transaction-aware variant: the caller opens one here
and passes it down where it would have passed a connection. The closure's error
type is the caller's, so a `WriteError` survives the round trip instead of being
flattened into a database error.

```rust
schema::in_transaction(&mut connection, |tx| {
    values.overwrite(tx, object, "title", "new")?;
    history::record(tx, object, "title", Some("old"), Some("new"), Some(batch))?;
    Ok(())
})?;
```

`migrate(&mut Connection) -> Result<()>` · `latest_version() -> i64`

Migrations exist from v1 even though there is only one, because building the
mechanism at the moment it is first needed means inventing how to change the
schema while changing it. Layer 3 adds the change set tables as v2. Each
migration runs in its own transaction, so a failure leaves the database at the
last version that fully applied.

V6 changes no table. It mounts every property instance that values are already
stored under and nothing mounts, appended after the existing order in the
order the values were first written; the reserved namespaces stay unmounted.
An import used to write `vrchat#1/category` without mounting `vrchat#1`, and a
value under an unmounted namespace is stored and never shown.

The bulk readers `values::all_object_ids`, `values::all_rows`,
`paths::all_located`, `carried::all` and `edges::all_to_terms` read the whole
library in one query each, for the sidebar's filter (`bridge.md`,
*bridge::query*).

### Tables

| table          | holds                                                        |
|----------------|--------------------------------------------------------------|
| `objects`      | identity, and `primary_property` (unread in v1)              |
| `object_paths` | where an object sits on disk — 0..N rows, `path` unique      |
| `values_`      | values under field paths, keyed `(object_id, field_path)`    |
| `mounts`       | this library's property instance order                       |
| `terms`        | vocabulary terms, keyed `(vocab, id)`                        |
| `aliases`      | surface forms collapsing to a term                           |
| `edges`        | one table, one `kind` column, target is an object or a term  |
| `history`      | field-level changes, grouped by `batch`                      |
| `deeds`        | what a person did: the rows it changed and its file steps    |

`field_path` rather than `path` in `values_`: one is where a value hangs on an
object, the other is where the object sits on disk, and two things called
`path` in one join is how someone writes the wrong query and gets rows back.

`kind`, `size`, `mtime` and `hash` hang on the location, not the object — an
object holding a folder and a zip has no single answer to "is it a file".
`hash` is null until computed, so reconcile must cope with null rather than
assume every row has one.

### What the database enforces

| guarantee                                   | mechanism                    |
|---------------------------------------------|------------------------------|
| one file belongs to one object              | `object_paths.path UNIQUE`   |
| one field holds one value                   | `values_` primary key        |
| an edge targets an object **or** a term     | `CHECK` on `edges`           |
| no edge outlives its target                 | foreign keys + `ON DELETE CASCADE` |
| an object id is never a string              | `STRICT` tables              |
| "what fits Manuka?" is one index hit        | `edges_by_term`              |

`edges.kind` is free text: the core does not enumerate valid edge kinds, so a
plugin adding `cites` or `remixes` needs no schema change.

## store::id

Object identifiers: 64-bit, time-ordered, and derived from nothing.

```text
 63   62        21 20       0
[sign][ milliseconds ][ random ]
```

An id says nothing about the object. A large library's own history is 174
products being moved between folders, and an identity that changes on move
loses every value and edge attached to it — so neither the path nor the content
can be the key.

Time in the high bits keeps a scan's thousand inserts landing at the right of
the B-tree rather than scattering it. Randomness in the low bits is what lets
two machines merge libraries without a rewrite, which the import contract
needs; a sequential counter would collide on every row.

42 timestamp bits run to 2109. 41 would have run out in 2039, which is not a
lifetime for a library meant to be kept.

`IdGenerator::new()` · `IdGenerator::with(clock, entropy)` · `next() -> i64`

`timestamp_of(id) -> u64` recovers the millisecond, for debugging.

### Collisions are expected

21 random bits is about two million values per millisecond. A scan inserting a
thousand objects puts them all in one millisecond, so birthday maths gives
roughly a one-in-five chance of a collision somewhere in the batch.

That is designed for rather than prevented: **the primary key is the guarantee,
and the caller retries on violation.** Retrying belongs to the caller because it
means knowing an insert failed, and this module has no database. A test asserts
collisions stay rare rather than absent — asserting they never happen would be
asserting the documented behaviour does not occur.

### `Clock` and `Entropy`

Both are traits with system implementations (`SystemClock`, `SystemEntropy`).
They are injectable so the collision path is reachable in a test; a generator
reading the clock directly could only be tested by waiting.

`SystemEntropy` is xorshift seeded from `RandomState`, not a cryptographic
generator. Ids are not secrets, and the property needed is spread within a
millisecond rather than unpredictability.

Both halves are masked when composed, so a clock past 2109 or an `Entropy`
returning more bits than the tail holds cannot corrupt the other half or push
an id negative. SQLite integers are signed, and a negative id would sort before
every existing row.

## store::values

Objects and the values hung on them. The first module that touches the
database: it creates objects, normalises paths going in, and hands rows to
`flatten` coming out.

It decides no policy. Writing into an empty field just happens; overwriting a
field that already holds something different is **reported, not applied**. What
to do about that — a reviewable change set — belongs to a layer that knows what
a change set is, and keeping the decision out of here is what lets one write
path serve an AI import, another machine's export and a shop fetch without
knowing which it is serving.

`Values::new()` · `Values::with_ids(generator)` — the second takes an injected
generator so a test can force an id collision.

| method                                  | does                                       |
|-----------------------------------------|--------------------------------------------|
| `create_object(&conn)`                  | new object, retrying past an id collision  |
| `set(&conn, object, path, value)`       | write into an empty field, else conflict   |
| `overwrite(&conn, object, path, value)` | write regardless — for an accepted change  |
| `get(&conn, object, path)`              | one stored value, by exact path            |
| `rows(&conn, object)`                   | every stored value, unresolved             |

`view(&rows, &mounts) -> FlatView` resolves. It is free rather than a method
because it needs no generator, and the borrow makes the lifetime plain: the
view points into the rows.

`mount_order(&conn) -> Vec<MountRow>` reads this library's order, and
`mounts(&rows) -> Vec<Mount>` borrows those rows as the list resolution takes.

The conversion lives here so it has one home. Without it every caller writes its
own and two of them eventually disagree about what an empty `shared` means —
the drift `flatten` exists to prevent.

`MountRow.shared` comes back empty, because the shared list is declared in each
plugin's manifest and the plugin host does not exist until layer 4. Layers 2 and
3 read values before then and get isolation, which is the safe reading of "no
manifest has said otherwise yet".

### `Written` and `WriteError`

`Written` says what happened: `Added` · `Unchanged` · `Replaced` · `Cleared`.
An empty value clears the field rather than storing a blank, since a blank is
the absence of a value and would leave a row resolution has to skip anyway.

`WriteError::Conflict { existing, incoming }` carries both values, which is
what the layer above turns into a change set entry. The others are `BadPath`,
`NoSuchObject` and `Database`.

### Path normalisation and id retries

Paths are normalised on the way in, so `booth/title` and `booth#1/title` cannot
both exist naming one value — the primary key compares strings, and without
this it would not catch them.

`forget_object(c, object)` is the counterpart, returning whether anything was
there. Everything hung on an object references `objects(id)` with `ON DELETE
CASCADE`, so one delete is the whole removal.

`create_object` retries a colliding id three times and then fails. Ids carry a
random tail, so two objects made in the same millisecond can draw the same one
and the primary key catches it. Retrying forever would turn a broken generator
into a hang instead of an error.

## store::carried

`attach(c, object, namespace, instance)` · `detach(...)` · `of_object(c, object)`

Which properties an object carries **by decision**. "This is a paper" and "this
paper has a DOI" are two statements, and only the second used to be storable.

Carried properties used to be derived from the values written under them, so
somebody who chose a type in the picker and filled nothing in got an object
carrying nothing — no panel, no viewer, no region, and no message saying the
choice had been dropped. Under multi-select that is the common case rather than
an edge one: people confirm with some forms left blank.

### Not a marker field

`paper#1/present = true` was tried, and migration V3 exists to delete those
rows. A marker has to be understood by flattening, filtered out of every read,
and cleaned up when abandoned. A table keeps flattening about values, which is
all it was ever for.

### Carrying is not mounting

A mount is library-wide and orders every object's regions. This is one object
saying which properties apply to it. An object can carry a property the library
does not mount; its values wait in storage, exactly as
[architecture.md](../explanation/architecture.md) describes.

`attach` refuses a name that is not one, asking
[`path::is_namespace`](#reserved-namespaces): a namespace arrives whole here, so
`/` and `#` are still in it, and both are what must not be there when the
instance is a separate argument. `MountRef::parse` is the wrong tool — given
`booth#1` it succeeds and returns `("booth", 1)`, discarding the caller's
mistake rather than reporting it.

`attach` is idempotent — choosing a type twice is one decision. `detach` leaves
the values alone, so undoing a mis-click does not destroy what was typed before
it, and they read back the moment the property returns.

### Reserved names are refused here too

`attach` returns `CarriedError::Reserved` for anything in
[`path::RESERVED`](#storepath), and `NotAName` for a blank.

The other two guards on reserved namespaces do not reach this table.
`plugin::manifest` refuses a plugin *declaring* `fs`, and flattening never lets
a stored field compete with a core one — but these writes never reach `values_`
and never pass through a manifest. Attaching `fs` would put `fs#1` into the list
that drives slot arbitration, through a door neither guard watches.

### Where `object.flat` gets `carries`

Three sources, collapsed into a set: properties carried by decision, properties
the object's locations observably bring (a `.pdf` is a pdf), and properties that
values already mention. Only the first survives an empty form.

## store::edges

Anything that points at something else. One table, one `kind` column: plugin
dependencies, product bundles, version successors and compatibility all reduce
to this, which is what makes "what fits Manuka?" one indexed query rather than
a scan over array fields.

```rust
enum Target {
    Object(i64),
    Term { vocab: String, id: String },
}
```

The table stores a target as three nullable columns with a CHECK that exactly
one shape is filled. This module does not repeat that shape — as an enum,
"both" and "neither" cannot be written down, so the CHECK is the guard against
anything reaching the table another way rather than the only guard.

| function                                   | does                            |
|--------------------------------------------|---------------------------------|
| `add(&conn, src, kind, &target)`           | record, idempotently            |
| `remove(&conn, src, kind, &target)`        | remove; absent is not an error  |
| `from(&conn, src, kind)`                   | what one object points at       |
| `to_object(&conn, dst, kind)`              | what points at an object        |
| `to_term(&conn, vocab, term, kind)`        | what points at a term           |
| `count_to_term(&conn, vocab, term)`        | how many, without reading them  |

`kind` is `Option<&str>` on the reads: `None` is every kind.

`add` is idempotent because a rescan reasserts what it found and that must not
grow the table.

`to_term` is the reverse lookup the object model exists to make cheap, and it
answers from what the library holds — a shop page lists every avatar a product
supports, while only some of those are owned. A test asserts the query plan
uses `edges_by_term`, since the one-table design rests on that not being a
scan.

Reading a row whose target is neither or both returns an error rather than
guessing. That is unreachable while the CHECK stands; the branch exists for the
day a migration drops it, and a test builds a table without the constraint so
the branch is one someone has seen work.

## store::vocab

Controlled lists of names that objects point at. A **term** is a name with
aliases and no path; an **alias** is one spelling of it.

Terms are separate from objects because the real library requires it: 73
avatars are referenced and 21 bases are owned, so modelling the rest as objects
would put 52 pathless shells in every listing and every backup.

| function                                | does                              |
|-----------------------------------------|-----------------------------------|
| `put_term(&conn, vocab, id, label)`     | add or relabel, idempotently      |
| `term(&conn, vocab, id)`                | one term, if it exists            |
| `terms(&conn, vocab)`                   | every term in a vocabulary        |
| `remove_term(&conn, vocab, id)`         | remove; aliases and edges cascade |
| `put_alias(&conn, vocab, surface, term)`| record a spelling                 |
| `resolve(&conn, vocab, surface)`        | which term a spelling names       |
| `aliases(&conn, vocab, term)`           | every spelling of one term        |
| `remove_alias(&conn, vocab, surface)`   | drop one spelling                 |
| `merge(&conn, vocab, from, into)`       | links and spellings to another term |
| `id_for(label)`                         | an id for a term a person named   |
| `vocabularies(&conn)`                   | vocabularies that have terms      |

`put_term` is idempotent because seeding runs whenever a plugin loads.

A term resolves by its own id without needing an alias for it.

### Folding, and what is not done

Surfaces are stored and compared folded to Unicode lowercase, so `LUMINA` and
`Lumina` — both present in the first library — are one spelling.

**Folding happens in Rust, never in SQL.** SQLite's `lower()` only folds ASCII:
`ÄÖÜ` comes back unchanged, so a term id carrying a non-ASCII capital would be
compared against a Rust-folded surface and never match. An author vocabulary
would hit this immediately.

Nothing else is done to a surface. `Kikyo!` does not resolve to `kikyo`, and
`sio` does not match inside `Expressions`. Loose matching against arbitrary
text is a different problem with different rules — short names need extra
evidence, which is a heuristic belonging to whichever plugin reads filenames.
This module answers "is this exact string a known spelling".

## store::history

What changed, when, and in which batch. One record is a field's before and
after; the log is small enough — a couple of megabytes for a library this size
after years of edits — to store plainly, with no delta packing. Thumbnails
never enter it, since replacing a cover replaces the file.

**Recording is the caller's to do.** `values` does not write history on every
set: a scan importing 1518 objects would produce 1518 entries saying a field
came into existence, which is not an edit but those fields existing for the
first time. History is for decisions — an accepted change set, a rename, a
value cleared — and the caller knows which of those it is doing.

| function                                          | does                         |
|---------------------------------------------------|------------------------------|
| `begin()` / `begin_at(clock)`                     | start a batch                |
| `record(&conn, object, path, old, new, batch)`    | record one change            |
| `record_at(&conn, clock, ...)`                    | the same, at a given time    |
| `of_object(&conn, object)`                        | one object's log, newest first |
| `of_field(&conn, object, path)`                   | one field's log, newest first  |
| `of_batch(&conn, batch)`                          | one batch, oldest first      |
| `previous_value(&conn, object, path)`             | what a field held before     |
| `len(&conn)`                                      | how many entries             |

`old` and `new` are `Option<&str>`: `None` before means the field was empty,
`None` after means it was cleared. Both `None`, or the two equal, records
nothing — an entry saying nothing happened would sit in the log forever making
every reader ask what it meant.

`of_field` is what makes a diff naturally scoped: `booth#1/price` and the local
`price` are separate facts, so their histories do not mix.

A batch reads oldest first, because undoing one means walking it backwards.

`previous_value` returns `Option<Option<String>>`, and both layers matter to a
caller offering an undo: the outer is whether the field was ever changed, the
inner whether it held anything before that change.

Nothing here updates or deletes an entry. The only way one leaves is with the
object it belongs to.

## store::settings

`get(&conn, key)` · `set(&conn, key, value)` · `all(&conn)`

One table of strings, migration V5. What a library has decided about itself:
the theme, how deep a plugin's groupings go. Keys are namespaced by
convention and the core reads none of them. See
[settings.md](settings.md).

`values::reorder_mounts(&conn, order)` puts the mounts in a new order, every
mount named; a mount left out would keep its old position and sit somewhere
nobody chose, and a mount named that is not mounted is refused since mounting
is what choosing a property does.

## store::deeds

What was done, kept so that it can be undone
(`2026-12-25_what-was-done-can-be-undone.md`).

`watch` puts temporary triggers on every tracked table; `watched` reads what
they saw as `Change`s, a row before and after, with many changes to one row
folded into one. `record` keeps them. `flip` walks a deed the other way, after
checking that each row still stands as the deed left it, and watches itself: a
row it did not mean to touch is a refusal too. `gather` makes one deed of all
that came after a given one.

A table has to be in `TRACKED` to be watched. A test walks the schema and fails
on one that is neither there nor named as left out on purpose.

`About::join` folds a deed into the last one of its kind that said the same
word, within ten minutes: fetching two hundred listings is one thing to undo.

## store::merge

`absorb` makes two objects one. The one kept gains the other's paths,
properties, links and members, and the other is forgotten. A bare field it
lacks is filled from the other. A plugin's region is taken whole or not at all,
since two shop listings mixed field by field would be a product neither sells.

## store::backup

Whole copies of the database and going back to one
(`2026-12-25_a-backup-is-a-whole-copy.md`).

| function | does |
|---|---|
| `open` | opens the library's database, making the day's copy; from the newest whole copy if it is damaged |
| `take`, `list`, `remove` | a copy now; the copies there are; one fewer |
| `restore` | a copy of now, then the older one read into the open connection |

A copy is checked before it is trusted: it has to open, pass `quick_check` and
hold a schema this version can read.
