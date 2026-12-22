# contract

The shape of everything that crosses the library's edge.

One contract serves three cases: exporting a library for an AI to read,
importing what it suggests, and moving between machines. A future MCP server is
a protocol wrapper over this rather than a second way into the data — which
only holds if the three really are one shape, so they are.

## Document

```rust
struct Document {
    version: u32,
    source:  Option<String>,     // where these came from
    objects: Vec<ObjectRecord>,
    terms:   Vec<TermRecord>,
}
```

`Document::parse(&str)` · `Document::to_json()` · `VERSION`

A document from a **later** version is refused rather than read partially. A
later build may mean something different by a field this one knows, so
importing three quarters of it is worse than declining. An unknown *field*, by
contrast, is ignored — otherwise every addition would be a breaking change.

Absent fields are omitted rather than written as `null`, and values serialise
in sorted order. Both matter for the same reason: two exports of one library
should diff cleanly, and a document that is mostly nulls is one a person cannot
read.

## ObjectRecord

```rust
struct ObjectRecord {
    paths:  Vec<String>,              // locations; empty for a grouping
    id:     Option<String>,           // stable name when there is no path
    properties: Vec<String>,          // "vrchat", "booth#2": what it is
    values: BTreeMap<String, String>, // "booth#1/price" -> "2900"
    edges:  Vec<EdgeRecord>,
    reason: Option<String>,
}
```

### Properties say what a thing is

A value under `booth#1/` already says an object has a Booth listing.
`properties` is for the other case: a property a person chose and left empty,
or a scan that knows a folder is a product before it knows anything about it.
Importing one attaches it to the object and mounts it. A string that is not a
property name refuses the whole document, since it could never be drawn.

### Fields are carried, not enumerated

A large library's own export shows why: of 179 source records, `note` appears
on 38, `same_product_as` on 7, `reclassify` on 3. A struct with a field per key
would be mostly `None`, and every plugin adding a property would mean editing
it.

So a record carries value paths and values — the same pairs `values_` holds.
The core moves them without knowing what any of them mean.

### Matching is on path, and importing is idempotent

Importing one document twice changes nothing the second time. That is what
makes an import safe to retry after a failure, and what lets an
export-and-reimport be a test of the round trip rather than a source of
spurious changes.

A grouping has no path to match on, so it carries `id` instead — a second
import updates the grouping rather than making another.

### A path is a claim, not a measurement

Importing records each path as a location of its object. A location the
library already holds keeps its size, time and hash: a document cannot measure
a file, and a scanning plugin imports every product on every run, so writing
the path over again used to wipe the hashes a rescan proves moves with.
Leaving a path out of `folders` is the default rather than a statement that it
is a file, so a known folder stays a folder; listing a known file under
`folders` makes it one.

### Reasons

`reason` is required on anything a machine suggested and absent from a plain
export.

Not decoration: during the manual cleanup a classifier repeatedly filed outfits
as editor tools because they bundled lilToon, and the mistake was only obvious
once the reasoning was visible. A suggestion reading "contains Editor/*.cs" is
one a person can reject on sight.

## EdgeRecord and TermRecord

An edge names `object` (a path) **or** `term` (`avatar:manuka`), never both and
never neither — as in the edge table. `is_well_formed()` reports a record that
does; nothing resolves it to a guess.

`EdgeRecord::to_object(kind, path)` · `EdgeRecord::to_term(kind, vocab, term)`
· `term_parts()`

`TermRecord` carries a term and its spellings: `桔梗`, `Kikyo`, `Kikyou`.

## Export

`export::document(&conn) -> Exported`

The other direction, and the test of the contract's promise that one shape
goes both ways: a library exported and imported into an empty one holds the
same values, edges and terms, and an export of the receiving library says the
same thing. Every object's paths with which are folders, its values, its
edges, its terms' spellings. The import key becomes the record's `id` rather
than a value, so an import of the export matches the objects it came from.
Sizes and hashes are not written; a scan observes those, and the receiving
library looks for itself.

An edge to an object with no path cannot be written, since the contract names
an object target by path and a grouping has none. Those are counted in
`edges_left_out` rather than written as something the import would skip.

`library.export.file` and `library.import.file` (`bridge::transfer`) take an
absolute path the operating system's dialog handed back — the person chose
it, which is why the two are `APP_ONLY` and the only commands not confined to
the root — and the shell has **Import…** and **Export…** beside Rescan.
