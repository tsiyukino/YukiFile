# Documentation

## Explanation

- [architecture.md](explanation/architecture.md) — the object model, properties,
  edges, vocabularies, change sets, and how plugins attach to the core.

## Decisions

- [2026-09-01 object-property model](decisions/2026-09-01_object-property-model.md)
  — why properties are typed but stored under namespaced paths.
- [2026-09-01 vocabularies, not empty objects](decisions/2026-09-01_vocabularies-not-empty-objects.md)
  — why referenced names are terms rather than pathless objects.
- [2026-09-01 Tauri and the plugin boundary](decisions/2026-09-01_tauri-and-plugin-boundary.md)
  — runtime choice, and where the line between plugin code and core code sits.
- [2026-09-01 Primer, not a GitHub clone](decisions/2026-09-01_ui-primer-not-github-clone.md)
  — design system, which GitHub patterns to copy, and the quality bar for the UI.
- [2026-09-01 v1 scope and build order](decisions/2026-09-01_v1-scope-and-build-order.md)
  — why the first version ships a PDF plugin rather than the VRChat one, and
  why unitypackage support waits for a consumer.
- [2026-09-01 viewer extension point](decisions/2026-09-01_viewer-extension-point.md)
  — why a viewer renders into a region without knowing where that region is.
- [2026-09-02 core properties](decisions/2026-09-02_core-properties.md)
  — the reserved set the core cannot run without, and why it lives in its own
  tables.
- [2026-09-02 objects may span paths](decisions/2026-09-02_objects-may-span-paths.md)
  — an object sits at zero, one or several locations; a path still belongs to
  one object.
- [2026-09-02 fields have sources, not winners](decisions/2026-09-02_fields-have-sources-not-winners.md)
  — reading returns every source for a field, and fields do not compete unless
  a plugin says they do.
- [2026-09-02 mount order and pins](decisions/2026-09-02_mount-order-and-pins.md)
  — one library-wide rule, plus per-object choices that stay visible where they
  apply.
- [2026-09-02 UI ownership follows properties](decisions/2026-09-02_plugins-own-the-object-page.md)
  — contributions are (property, slot) pairs, actions are independent of
  layout, and grids are never owned.
- [2026-09-02 v1 scope, revised](decisions/2026-09-02_v1-scope-revised.md)
  — why layout ownership and the component library wait for a second plugin.
- [2026-09-02 commands live in a bridge](decisions/2026-09-02_commands-live-in-a-bridge.md)
  — why the annotation rule got narrower and stricter at once, and what an
  allowlist cannot enforce on its own.
- [2026-09-02 a leading dot does not hide anything](decisions/2026-09-02_dot-prefixed-entries-are-not-hidden.md)
  — why the scan ignores the Unix convention, and what it would have cost.
- [2026-09-03 a viewer gets a URL, not bytes](decisions/2026-09-03_a-viewer-gets-a-url-not-bytes.md)
  — why rendering a file and reading it are separate capabilities, and what
  the split still does not solve.
- [2026-09-11 a library says which plugins it uses](decisions/2026-09-11_a-library-says-which-plugins-it-uses.md)
  — what is installed and what a library runs are two questions.
- [2026-09-11 choosing a type is storable](decisions/2026-09-11_choosing-a-type-is-storable.md)
  — why a property chosen and left blank still has to be carried.
- [2026-10-23 reading a Unity package is core work](decisions/2026-10-23_unitypackage-reading-is-core.md)
  — the deferred question, settled on evidence: a plugin never holds bytes.
- [2026-10-24 the network is lent to a press](decisions/2026-10-24_the-network-is-lent-to-a-press.md)
  — how "only when the user presses a button" became a shape: an api a plugin
  holds only while its action runs, for the hosts it named.
- [2026-11-02 a switch can stand for a press](decisions/2026-11-02_a-switch-can-stand-for-a-press.md)
  — actions a plugin allows to run by themselves, once a person switches them
  on for a library; the same hosts, off by default.

- [2026-12-22 the window is made of places](decisions/2026-12-22_the-window-is-made-of-places.md)
  — a sidebar of places, plugin pages among them, one list of commands
  everywhere, and two languages.
- [2026-12-22 the library moves files](decisions/2026-12-22_the-library-moves-files.md)
  — nothing overwrites, nothing deletes, and the record follows the file.
- [2026-12-22 installed plugins are plain modules](decisions/2026-12-22_installed-plugins-are-plain-modules.md)
  — how a plugin arrives without a build, and why it is not a sandbox.
- [2026-12-22 names inside packages are evidence](decisions/2026-12-22_names-inside-packages-are-evidence.md)
  — what a plugin may infer, and the rules that keep it from guessing.
- [2026-12-25 what was done can be undone](decisions/2026-12-25_what-was-done-can-be-undone.md)
  — every change is watched and kept whole, files included, and an undo refuses
  rather than guess.
- [2026-12-25 a backup is a whole copy](decisions/2026-12-25_a-backup-is-a-whole-copy.md)
  — made without asking, thinned by age, and what a damaged library opens from.
- [2026-12-25 tidying is shown first](decisions/2026-12-25_tidying-is-shown-first.md)
  — find, list, untick, all or none, one undo.
- [2026-12-25 a preview is asked about a file](decisions/2026-12-25_a-preview-is-asked-about-a-file.md)
  — why the space bar needed a slot of its own.
- [2026-12-25 outside the library is lent by folder](decisions/2026-12-25_outside-the-library-is-lent-by-folder.md)
  — the downloads folder and Unity projects, and what a plugin is not told.

## Reference

Per module, except the first, which is where to start for writing a plugin.

- [plugin-sdk.md](reference/plugin-sdk.md) — writing a plugin: the manifest,
  the modules, what they are given, and installing one.
- [store.md](reference/store.md) — objects, values, edges, vocabularies,
  history, and the schema they live in.
- [scan.md](reference/scan.md) — walking a library root, typing entries, and
  working out what changed.
- [commands.md](reference/commands.md) — heavy work a plugin calls into.
- [contract.md](reference/contract.md) — the import and export document shape.
- [changes.md](reference/changes.md) — proposals, review, and applying them.
- [plugin.md](reference/plugin.md) — manifests, dependency resolution, load order.
- [plugin-host.md](reference/plugin-host.md) — the TypeScript half: which
  contributions render where, and fetching a plugin's modules.
- [bridge.md](reference/bridge.md) — where the allowlist becomes callable
  commands, and how a path a plugin names is kept inside the library.
- [archive-plugin.md](reference/archive-plugin.md) — the first built-in, plugin
  discovery, and how a plugin calls the core.
- [app.md](reference/app.md) — startup, configuration, the frontend entry
  point, and the one door to the Tauri runtime.
- [object-page.md](reference/object-page.md) — the framework's object page,
  editing it, the panel contract, and how a failing plugin stays contained.
- [grid.md](reference/grid.md) — the main view: what the library holds as a
  grid of covers, the sidebar's filters, favourites and saved views, a quick
  look, and where a card's picture and name come from.
- [files.md](reference/files.md) — the Files, New downloads and Tidy up places,
  changing the disk, undoing it, and making an object by hand.
- [review.md](reference/review.md) — the change set screen: deciding what a
  proposal may write, entry by entry.
- [term-page.md](reference/term-page.md) — tags and names: vocabularies, a
  term's page, and looking after both.
- [settings.md](reference/settings.md) — what a library has decided about
  itself, its backups, and the plugins on this machine.
- [paper-plugin.md](reference/paper-plugin.md) — the first semantic property, and the first form.
- [pdf-plugin.md](reference/pdf-plugin.md) — the viewer slot's first consumer,
  and how a plugin renders a file it cannot read.
- [unitypackage-plugin.md](reference/unitypackage-plugin.md) — the package
  reader's first consumer, and the folders where a vendor's name sits.
- [vrchat-plugin.md](reference/vrchat-plugin.md) — the plugin the design came
  out of: finding products, reading what they are, Booth, Unity packages and
  projects, the wardrobe and its looks, and what it all cost.
