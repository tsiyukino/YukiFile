# Writing a plugin

A plugin is a folder with a `manifest.json` and the JavaScript modules the
manifest names. Nothing is compiled for you: ship modules a browser can run.
`examples/disk-use/` is a whole one in three short files, and the quickest way
to start is to copy it.

```
my-plugin/
  manifest.json
  view.js
```

## The manifest

```json
{
  "id": "example.disk-use",
  "name": "Disk use",
  "version": "1.0.0",
  "description": "Shows what takes up the space in a library.",
  "api": 1,
  "contributes": { "views": { "disk use": "./view" } },
  "labels": { "zh-CN": { "disk use": "占用空间" } }
}
```

`id` is the plugin's name for good: settings are stored under it and a newer
version replaces the installed one by it. `api` is the host contract it was
written against, `1` today and `1` when left out. A plugin asking for a newer
one is skipped with that reason.

Module specifiers name no extension. `./view` finds `view.js` or `view.mjs`.

### What `contributes` can hold

| key | is | drawn or used where |
|---|---|---|
| `properties` | kinds of thing this plugin defines | the picker, an object's page |
| `shared` | fields that join a common one, such as `title` or `cover` | everywhere the field shows |
| `file_types` | extension to the properties it brings | attached by a scan |
| `vocabularies` | controlled lists of names, such as `avatar` | Tags and names, the sidebar |
| `links` | vocabulary to the kinds of link to it, the usual one first | an object's page, bulk changes |
| `facets` | fields worth filtering by | the sidebar, cards, list columns |
| `columns` | property to fields worth a column | the list layout |
| `panels` | property to module | that property's section on an object's page |
| `viewers` | property to module | the viewer on an object's page |
| `forms` | property to module | adding an object by hand |
| `actions`, `action_module` | property to action names, and the module running them | an object's page, right click, the palette |
| `library_actions`, `library_action_module` | the same for the whole library | the actions menu, the palette |
| `automatic_actions` | library actions that may run by themselves once switched on | Settings |
| `views` | page name to module | the navigation |
| `view_icons` | page name to a picture's name, below | beside the page's name |
| `previews` | file extension to module | a quick look at a file, with the space bar |
| `archives` | file extensions the core can unpack | Unpack, New downloads, Tidy up |
| `settings` | what a person can set | Settings, under the plugin |
| `hosts` | hosts a press may reach: `booth.pm`, `*.booth.pm` | the network |
| `opens` | file extensions a press may open with their own program | the system |

`requires.properties` names properties another plugin has to provide. Requiring
one is also what lets a plugin put a panel or an action in its section.

`view_icons` can ask for `book`, `calendar`, `graph`, `heart`, `image`, `list`,
`package` or `person`. Any other name gets the plain one.

[plugin.md](plugin.md) says what makes a manifest refused.

### Settings

```json
{ "key": "largest", "label": "How many to show", "kind": "number", "default": "12", "help": "…" }
```

`kind` is `text`, `number`, `toggle` (stored as `on` or nothing), `choice`
with `options`, or `folder`: one on this computer, chosen in the system's
dialog. A plugin cannot read in such a folder. It can hand the setting's name to
a command that looks there for it, such as `unityProjects`. The application draws the control. Read the value with
`api.settingGet("<plugin id>/<key>")`; it is `null` until a person sets it, so
the default has to be in the code as well.

### Words

`labels` maps a language to a map from a word as the plugin writes it to its
translation. It covers what the manifest shows and what the code says through
`t`. A word with no entry is shown as it is.

## Modules

| slot | exports | is given |
|---|---|---|
| panel | default, a component | `api`, `objectId`, `property`, `instance`, `press`, `onChanged` |
| viewer | default, a component | `api`, `objectId`, `property`, `instance` |
| form | default, a component | `api`, `property`, `paths`, `initial`, `onDone` |
| preview | default, a component | `api`, `at`, `name`, `url`, `looks`, `onLook` |
| view | default, a component | `api`, `press`, `generation`, `onOpen`, `onShow`, `onChanged` |
| object actions | `runObjectAction` | `api`, `action`, `objectId`, `property`, `instance` |
| library actions | `runLibraryAction` | `api`, `action`, `progress` |

An action resolves to `{ summary, changed }`: a line for the person, and
whether the library should be read again. Throwing is fine; the message is
shown.

`generation` goes up whenever the library changes. A view that reads the
library reads it again when it does. `onOpen(id)` shows an object's page and
`onShow({ properties, fields, terms })` narrows the grid.

A preview is shown a file and not an object. `at` is its path, with `member`
when it is inside an archive. `url()` resolves to where the page can fetch it,
and for a member costs unpacking it, so ask only when it is needed. A preview of
something that holds others can call `onLook(member, among)` to look at one of
them, where `looks(name)` says there is a preview for it. People go through
these with the arrow keys held down: draw something soon, and let go of what
was loaded when the component is taken away.

`src/plugin-host/panel.ts` has the types.

## The SDK

```js
import { h, useState, ui, t } from "/@yukifile/sdk.js";
```

| export | is |
|---|---|
| `React`, `Fragment`, `h` | the page's own React; `h` is `createElement` |
| `useState`, `useEffect`, `useMemo`, `useCallback`, `useRef`, `useReducer`, `useContext`, `useId`, `createContext`, `memo` | from the same React |
| `ui` | components, below |
| `t(text, values)` | the text in the person's language, with `{names}` filled in |
| `label(name)` | a field or value name as a person reads it |
| `sizeInWords(bytes)` | `1.2 GB` |

Do not bundle React. A second copy loads and then fails at the first hook.

`ui` holds, from Primer: `ActionList`, `Blankslate`, `Button`, `Checkbox`,
`CounterLabel`, `Dialog`, `FormControl`, `Heading`, `IconButton`,
`InlineMessage`, `Label`, `Link`, `SegmentedControl`, `Select`, `Spinner`,
`Stack`, `Text`, `Textarea`, `TextInput`, `Token`. And three of the
application's own:

- `CardGrid`: objects as the library draws them. Takes `api`, `rows` from
  `objectSummaries`, `onChoose(row)`, and optionally `size`, `label`, and
  `selected` with `onToggle(row)` for picking several. The space bar looks at
  any of them.
- `Picture`: a stored picture by `path`, with `children` shown while there is
  none.
- `PageHead`: a page's `title`, a `detail` line, and buttons as `children`.

Colours come from Primer's CSS variables (`var(--fgColor-default)`), which is
what makes a page follow light and dark.

`src/ui/kit.test.tsx` holds `sdk.js` and the page to the same list.

## Reading

`api` is the same for every module. `src/plugin-host/commands.ts` has each
method's types; the ones most plugins want are:

| method | answers |
|---|---|
| `objectFlat(id)` | one object, resolved: shared fields, sections, locations |
| `objectQuery(filter, sort, offset, limit)` | matching ids and how many in all |
| `objectSummaries(ids, fields, vocabularies)` | what a card needs, for many |
| `objectEdges(id)` | what it points at |
| `termDetails(vocab)`, `termObjects(vocab, term)` | names with their spellings; what points at one |
| `fsWalk(under, depth)`, `pathList()` | the disk; what the library recorded |
| `archiveList(path)`, `unitypackageList(path, member)` | an archive's or a package's contents, not unpacked |
| `fileUrl(path)`, `archiveMemberUrl(path, member)` | a URL the page can draw a file from |
| `unitypackagePreviews(path, member)` | the pictures Unity drew of a package's assets |
| `unityProjects(setting)` | the Unity projects on this computer, by key, without their paths |
| `unityImported(project, packages, look)` | how many of each package's assets a project has |
| `settingGet(key)` | a setting |

Paths are relative to the library and use `/`. `fsWalk` reports them relative
to the folder it was asked about.

## Writing

There is one way: `api.importPropose(label, document)`, where the document is
JSON in the contract's shape ([contract.md](contract.md)).

```js
await api.importPropose("Read from files", JSON.stringify({
  version: 1,
  source: "my plugin",
  objects: [{
    paths: ["Hair/braid.zip"],
    properties: ["vrchat"],
    values: { "vrchat#1/category": "Hair" },
    edges: [{ kind: "supports", term: "avatar:mirelle" }],
    reason: "sits in the Hair folder"
  }],
  terms: [{ vocab: "avatar", id: "mirelle", label: "Mirelle", aliases: ["ミレル"] }]
}));
```

A blank field is filled at once. A field that already says something else waits
under Review until a person decides. Proposing the same thing twice changes
nothing.

## The network and other programs

A panel or a view gets `press`. Inside a click,
`press((api) => api.httpGet(url))` hands over an api with four more methods:
`httpGet`, `coverFetch`, `fileOpen` and `fileReveal`. Actions get that api
directly, since running one is a press.

`httpGet` and `coverFetch` reach the hosts in `hosts`, over https. `fileOpen`
opens the kinds in `opens`. Outside a click `press` refuses.

## Installing

**Settings → Plugins → From a folder…** or **From a zip file…**, then restart.
The plugin is copied to `%APPDATA%\yukifile\plugins\<id>`; installing it again
replaces it, with the old copy in the recycle bin. While working on one, edit
the installed copy and restart, since files are served from there without
caching.

An installed plugin runs in the page beside the application's own code. What
the manifest asks for limits what the host hands over. It is not a sandbox, so
install only what you would run.

## Testing one

Logic that takes `api` as an argument is testable with an object that answers
the few calls it makes. In this repository `vitest` maps
`/@yukifile/sdk.js` to the real file, so `examples/disk-use/disk-use.test.tsx`
renders the page as the application would.
