# plugin

What a plugin declares, and how the core arbitrates between plugins.

The core is an arbiter. It reads manifests, checks that everything required is
provided by something, and hands back a load order. It never asks a plugin to
identify itself beyond its manifest, and `src-tauri/tests/boundary.rs` fails if
core source names a specific plugin.

## plugin::manifest

`Manifest::parse(&str)` · `Manifest::check()` · `Manifest::scope()`

```rust
struct Manifest {
    id, name, version, description: String,
    api: u32,                 // the host contract it was written against
    contributes: Contributes,
    requires: Requires,
    labels: language -> word -> translation,
    directory, origin,        // filled in by discovery, never declared
}
```

### Dependencies name properties, never plugins

`Requires` holds property names and has **no field that could hold a plugin
id**. An AI-summary plugin requires `vrchat`; whichever plugin provides it
satisfies that, so swapping one provider for another is not a migration. The
rule is not one anybody has to remember, because there is nowhere to write the
violation down.

### UI contributions are keyed by property

`panels`, `actions`, `viewers`, `columns` and `forms` are all keyed by the
property they are scoped to. A plugin does not say where on screen it wants to
be; the core places that property's region, and ordering falls out of mount
order.

Visibility follows from the same key: a contribution appears when the object
carries the property. Panels, actions and columns need no separate rule.

**Requiring a property is the ticket into its region.** A contribution keyed by
a property the plugin neither declares nor requires is refused at parse
(`UnscopedContribution`) — the permission check and the dependency declaration
are the same statement.

### `forms` draws before its object exists

The one slot whose visibility does not follow from what an object carries,
because there is no object yet. Someone has picked the property in the picker
and nothing has been written; the form is what asks for the rest.

```json
"forms": { "paper": "./newpaper" }
```

Keyed and scoped like every other contribution, so a plugin that will draw the
second step for `paper` must declare or require `paper`. Knowing that a paper
has a DOI belongs to that plugin and nowhere near the core.

Declaring a property without a form is ordinary — the core draws a plain one.

### What belongs to the library is not keyed

`library_actions`, `views`, `settings`, `vocabularies` and `links` name no
property: a scan, a page about every object and a list of tags have no region
to be scoped to. [plugin-sdk.md](plugin-sdk.md) lists every key.

### `api`

`API` is the contract this build offers. A manifest asking for a newer one is
refused (`NewerApi`), so it is skipped with a reason rather than loaded to fail
at the first prop it does not get.

### `opens` is `hosts` for programs

File extensions a press may hand to the system's program for them. Starting a
program is as much a way out as the network is.

Ordering, when several properties are picked at once, is mount order. That is
the same rule the other slots use, and inventing a second priority list would
give the user two places to manage one thing.

### Reserved names

`fs`, `@pin` and `@import` belong to the core. A plugin declaring one is
refused rather than allowed to shadow something it does not know exists.

`file_types` maps an extension to the factual properties it brings, which is
how the core holds the matching and none of the extensions.

### `facets` names what the sidebar counts

Bare field names: `["category", "vendor"]`. The sidebar lists each one's
values with a count and narrows the grid to what is chosen. The core counts;
which fields mean something to a person browsing is the plugin's knowledge,
and a field with a thousand distinct values makes a poor facet in a way only
the plugin knows. A path, a pin or a name with a space is refused.

### `automatic_actions` may run without a press

Library actions a plugin allows to run by themselves: `["fetch booth
listings"]`. Each must also be in `library_actions`, or the manifest is
refused. Listing one does not make it run; a library runs it only after a
person switches it on in settings, and then once when the library opens and
after a scan, an import or an added object
(`2026-11-02_a-switch-can-stand-for-a-press.md`). It is handed the api a press
would hand it: the network for `hosts` and no other.

A library action may report how far it has got through the optional
`progress(done, total)` it is handed; the shell shows it in the Library menu's
button, or in the header when the action is running by itself.

### Module specifiers name no extension

`"./panel"`, never `"./panel.js"`. Which extension a module carries on disk --
`.ts` in development, `.js` after a build, a hashed name after bundling -- is
the resolver's business, and a manifest that spells one out has to be edited
whenever the build output changes. `ExtensionInSpecifier` refuses it.

Path syntax is left alone: `./panels/v1.2/Booth` and `../panel` both pass,
because the check reads the last segment's extension rather than looking for
dots.

## plugin::discover

`in_directory(root) -> Found { manifests, skipped }`

A plugin is a directory holding a `manifest.json`. Discovery reads them and
hands back what parsed, alongside what did not and why.

`built_in()` is the same for the plugins compiled in, and
`everything(installed)` is both, each manifest marked with its `origin`. An
installed plugin cannot take a built-in one's id.

**Reading is not loading.** A broken directory is skipped and reported; an
unsatisfied dependency refuses the whole set. See
[archive-plugin.md](archive-plugin.md) for why the two are separate calls.

## plugin::enabled

`read(data) -> Enabled { ids, complaint }` · `filter(manifests, ids)` ·
`missing(manifests, ids)`

What is installed on this machine is one question; what this library runs is
another. Discovery answers the first, this answers the second, and `main`
filters between them before the registry loads.

A library declares its plugins in `.yukifile/plugins.json`, a JSON array of
ids. **Absent means all**: a library that has never said anything about plugins
is not a library that wants none, and starting empty would make every existing
library go dark. An empty array means none, and the difference between the two
is the point.

**A broken list runs everything and complains.** Unreadable, malformed, or the
wrong shape leaves `ids` as `None`, so the library opens with every plugin
running and a warning rather than opening dark with nothing saying why. The
same stance `discover` takes on a directory that will not parse.

Ids naming nothing installed are reported through `missing`: a typo and an
absent install look identical from inside a library that quietly runs without
the plugin.

### Disabling a dependency does not stop the application

`main` loads with `Registry::load_what_fits`. Switching off a plugin another
one needs leaves both out, the second with that as its reason, and the window
opens.

### Why this exists

Without it, every plugin under `plugins/` runs in every library. Then "record
every file and folder" is not a choice anybody made -- it is what happens
because a directory exists, which is a decision taken where the user cannot see
or change it. That is the same mistake as putting the scanning rule in the
core, one layer out.

## plugin::registry

`Registry::load(Vec<Manifest>) -> Result<Registry, RegistryError>` ·
`Registry::load_what_fits(Vec<Manifest>) -> (Registry, Vec<(id, reason)>)`

`load` is all or nothing, for a set somebody wrote down: the tests hold the
built-in plugins to it. `load_what_fits` is for what a machine happens to have.
It leaves out the plugin the error names and tries the rest again, until what
is left satisfies itself.

| method                    | answers                                      |
|---------------------------|----------------------------------------------|
| `plugins()`               | everything, in load order                    |
| `provider_of(property)`   | which plugin defines it                      |
| `scoped_to(property)`     | everyone with something to show in its region |
| `shared_fields()`         | which fields compete for a bare name          |

`scoped_to` includes plugins that *require* the property as well as the one
that defines it — requiring it is what buys the right to contribute there.

`shared_fields` is what `flatten` needs. A plugin declaring nothing shared
keeps every field to itself, which is the safe default: fields that compete by
accident change values on objects the user never touched.

### What is refused

| error               | why                                              |
|---------------------|--------------------------------------------------|
| `DuplicateId`       | two plugins claim one id                          |
| `DuplicateProperty` | a property is a contract; two definitions of one contract means one is about to surprise somebody |
| `Unsatisfied`       | something requires a property nothing provides    |
| `Circular`          | plugins require each other, so no order starts them all |

Load order is a depth-first walk that reports a cycle rather than looping, and
the error names every plugin in the chain.

## plugin::install

`install(from, plugins, built_in, discard) -> Result<Manifest, InstallError>`

A folder or an archive of one, read before it is kept. An archive that wraps
everything in one folder, as code hosts make them, works the same. It is copied
aside and then moved to `<plugins>/<id>`, and the version it replaces goes
through `discard`, which is the recycle bin. More than 256 MB is somebody
choosing the wrong file, and is refused.

## plugin::serve

`file(plugins, request) -> Option<Served>`

The files of installed plugins, over the `yukiplugin` scheme. Names only: a
path with `..`, a drive or a root is refused before the disk is asked, and the
answer is checked to be inside the plugins folder after, for a link that leads
out. A request naming no file is tried with `.js` and `.mjs`, since a manifest
names modules without one. `/@yukifile/sdk.js` is the application's own
([plugin-sdk.md](plugin-sdk.md)).

## plugin::commands

What a plugin may ask the core to do.

Plugins are TypeScript; the heavy work is not. Scanning, hashing, archive
reading and database access are Rust, exposed as commands a plugin calls — so
the barrier to writing a plugin stays low without costing performance, because
a plugin is never the thing doing the scanning.

`ALLOWED` · `is_allowed(name)` · `lookup(name)` · `proposing()`

### The surface is a list, not a scattering of annotations

Every command a plugin can reach is one row in `ALLOWED`. Widening what plugins
can do is then a diff to one array.

Marking functions individually would work as well at runtime and much worse in
review: nobody notices one more annotation in a file of forty, and "what can a
plugin do?" would have no single place to answer it. `boundary.rs` confines
Tauri command attributes to `src/bridge/` and fails unless the set of them
equals this list, in both directions -- see [bridge.md](bridge.md).

What the list cannot say is what a command may do with its arguments. `hash.of`
is read-only, but nothing here stops it reading the whole disk; that check
lives in `bridge::library`.

Each row carries a `reason`. A command nobody can justify in a sentence is a
command that should not be on the list, and a test refuses an empty one.

### What is deliberately absent

**No command writes a value, an edge or a term.** The only `Propose` command is
`import.propose`: a plugin submits a document and a person reviews it. A plugin
quietly overwriting a decision is the failure change sets exist to prevent.

Nothing opens a file dialog, spawns a process, or reaches the network.
`docs.yml` says network access happens when the user presses a button, and a
plugin is not a button.

A row's `effect` is `Read`, `Propose` or, on `APP_ONLY`, `Write`. The list
itself is the reference: `src-tauri/src/plugin/commands.rs`, with a reason for
every row.
