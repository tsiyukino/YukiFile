# The application

How the pieces become something that runs.

Until this layer the project built and tested but had no entry point. There is
one now: a Tauri binary that opens a library, loads plugins, and points a
webview at a React frontend.

## Startup

`src-tauri/src/main.rs`

```
library_root()  → a switch made in the window, the first argument, the last library, or a scratch one
open_library()  → .yukifile/library.db, created on first run
load_plugins()  → the built-in ones and the installed ones, then Registry::load
register_commands!(builder).run(...)
```

Both pieces of state — the `Library` and the `Registry` — are handed to Tauri
with `manage`, which is how the annotated commands receive them.

### One bad plugin costs itself

A folder that will not parse is skipped. A plugin that clashes with another, or
needs a property nothing provides, is left out, and so is whatever needed it
(`Registry::load_what_fits`). Each is logged and listed in Settings with its
reason. What is on a machine is whatever a person has installed so far, and one
part of it being wrong must not be a window that will not open.

### Where plugins are found

Two places. The built-in ones are compiled in: their manifests are embedded in
the binary and their modules are in the bundle. Installed ones are folders
under `%APPDATA%\yukifile\plugins`, read at startup and served to the page by
`plugin::serve` ([plugin.md](plugin.md)).

## Configuration

`src-tauri/tauri.conf.json`

`dragDropEnabled` is on, because files dragged in from
Explorer arrive with their paths only through Tauri's own drop event. The cost
is that HTML5 drag-and-drop does not work inside the window on Windows, and
nothing here uses it.

The config is plain JSON rather than JSON5, so it carries no comments — JSON5
needs a Cargo feature, which is not worth adding for the sake of annotations
that belong here anyway.

## Frontend

| file | does |
|------|------|
| `src/main.tsx` | mounts `App`, and offers plugins the SDK before any loads |
| `src/ui/App.tsx` | the shell: where a person is, and how the parts reach each other |
| `src/ui/Sidebar.tsx`, `places.ts` | the library's name and the places |
| `src/ui/TopBar.tsx` | search, what is running, what waits for review, library actions |
| `src/ui/command.ts`, `Menu.tsx` | something a person can do, and a menu of them |
| `src/ui/Palette.tsx`, `search.ts` | Ctrl K: everything by typing its name |
| `src/ui/objectWork.ts`, `fileWork.ts`, `libraryWork.tsx` | what can be done to an object, to files, to the library |
| `src/ui/useLibrary.ts` | what the window knows of the library, and reading it again |
| `src/ui/useKeys.ts` | the keys that work anywhere |
| `src/ui/ask.tsx`, `Toast.tsx` | asking a question; saying what happened |
| `src/ui/kit.ts` | the pieces plugins draw with ([plugin-sdk.md](plugin-sdk.md)) |
| `src/i18n/` | the application's words |
| `src/ui/invoke.ts` | the only file that imports `@tauri-apps/api` |
| `src/ui/theme.css`, `app.css` | the look, on Primer's variables; every page's layout |

### Places

Library, the plugins' own pages, New downloads, Files, Tags and names, Review,
Recent changes, Tidy up, Settings (`2026-12-22_the-window-is-made-of-places.md`). Under them the sidebar
holds what the current place needs, such as the grid's filters.

An object's page is drawn over the place it was opened from. The place is
hidden and not unmounted, so Back returns to the same folder, the same filters
and the same scroll.

`generation` counts the library's changes. Everything that reads the library
takes it and reads again when it moves.

### Commands

A `Command` is a label, an icon and what to run. The library's menu, the right
click on a card, an object's page and the palette draw lists of them. One thing
runs at a time for the library as a whole; what it did is said in a toast,
which leaves by itself when the news is good and stays when it is not.

| key | does |
|---|---|
| Ctrl K | the palette |
| `/` | the search box |
| Ctrl A | selects every match in the grid, not only the loaded pages |
| Ctrl Z, Ctrl Y | undoes the last thing done; does it again |
| Space | a quick look at what is under the pointer |
| Escape | lets go of the selection |

### Words

`t("Open file")` reads as itself until a dictionary has it, so the English is
the key. `tn` is for counts, `label` for names out of the data model. The
language follows the system unless the `language` setting says otherwise. A
plugin's `labels` join the dictionary; the application's own win where both
have a word. `i18n.test.ts` lists what a dictionary is missing.

### Actions that run by themselves

`src/ui/automatic.ts` runs the ones a person switched on when the library opens
and again after a library action, an import, an added object, or a switch
being turned on. A run asked for while one is going becomes one more after it.

### Themes

`main.tsx` imports Primer's primitives: the light and dark theme files and
the size, space and type scales. Primer's components read every colour from
those CSS variables; without the files they fall back to the light values
they were compiled with, which is why the dark theme never appeared before the
files were imported. The colour mode is set on the document element as well
as on the provider, so the body and the scrollbars follow it.
`theme.css` sets the application's own accent, corners and surfaces on those
variables for both modes, and `app.css` lays the window out on them. A raw
colour in `app.css` is a theme somebody forgot.

The shell holds two API objects. `api` is built from the allowlist and is what
every panel, viewer and form is handed. `app` is built from `APP_ONLY` and
reaches only the shell's own screens: a form returns values, and `app` is what
writes them. Keeping them as two values rather than one with more methods is
what makes "a plugin cannot write" a thing the type system says.

### One door to the runtime

`plugin-host/commands.ts` takes an injected `Invoke` so panels and the host are
testable without a running app. That holds only while there is one supplier, so
`src/ui/isolation.test.ts` fails if any other file imports `@tauri-apps` — the
same rule the Rust side keeps with `boundary.rs`, enforced the same way.

The test also asserts that `invoke.ts` still imports Tauri. Without that,
renaming the supplier would make the check vacuous: nothing would be exempt,
nothing would import Tauri, and it would pass while proving nothing.

### Theme follows the OS

`2026-09-01_ui-primer-not-github-clone.md` says light and dark are both
first-class. `useColorMode` subscribes to `prefers-color-scheme` rather than
reading it once, because a system that switches at sunset would otherwise
leave the window in yesterday's theme.

The toggle is a library setting, `theme`, on the settings page
([settings.md](settings.md)). `main.tsx` reads it once at startup and the
page changes it live; `system`, the default, is what following the OS always
meant. Stored in the library's own table rather than `localStorage`, so
copying the library copies the choice.

### Primer v38 removed `sx` and `Box`

Layout comes from `Stack` with named spacing tokens (`normal`, `condensed`),
not pixel values. There is no supported escape hatch for arbitrary spacing,
which is the design system working: two visual registers held together by
shared tokens was the decision, and bypassing the tokens is how they drift.

## Logging

`tauri-plugin-log`, writing to three places: the terminal, a file, and the
webview console. The file is the one that matters — three of the bugs found on
the first real runs were diagnosed by guessing from a screenshot, and a log to
send is what replaces the guessing.

Windows: `%LOCALAPPDATA%pp.yukifile\logs\yukifile.log`

Frontend command failures go through `invoke.ts` into the same file, so a
panel's complaint sits beside the command it called. The error is rethrown
untouched: callers switch on the tag, and swallowing it would turn a refusal
into a silence.

### Startup lines are logged from inside `setup`

The plugin attaches its logger in its own setup hook, which runs during
`run()`. Anything logged before that reaches a logger that does not exist and
vanishes — registering the plugin earlier does not help, because registration
is not attachment.

So `load_plugins` carries its skipped list out rather than logging it, and
startup reports from inside `setup`. That ordering was wrong twice before the
log file was checked, which is the argument for checking it: a logging setup
that looks installed and records nothing reads exactly like one that works.

`log:default` is granted in `capabilities/default.json`. Tauri 2 gates plugin
access per window, so the frontend call is denied without it.

## Building

```bash
npm run dev              # vite on 5173, then the window
npm run dev:lib -- path  # the same, opening a specific library
npm run build            # vite build, then the release binary
```

`cargo run` on its own is **not** enough during development: it starts the
binary without Vite, and the window points at a dev server that is not there.
`tauri dev` runs `beforeDevCommand` first, which is what starts Vite.

### Which library opens

In order: a switch made from inside the window, a folder named as the first
argument, the library opened last, and otherwise a scratch library
(`src-tauri/src/libraries.rs`). A remembered library whose folder is gone, a
drive not plugged in, is passed over and stays on the list.

What was opened is remembered in `libraries.json` in the application's own
config directory (`%APPDATA%\yukifile` on Windows), not in any library: which
library a machine opens is a fact about the machine. The list keeps the last
eight.

The scratch library sits under `target/` when the working directory is a
source tree, which is what `tauri dev` gives you, and in the config directory
otherwise. The working directory itself is never opened: from a shortcut it is
often the install folder, and making that a library would write `.yukifile/`
into it. Opening something rather than refusing to start is deliberate: a GUI
that exits with a message on stderr has, from where the user is sitting, done
nothing at all.

### Choosing a library from the window

The library's name at the top left opens **Libraries**: the ones opened
before, each with **Open** and a button to forget it from the list, and **Open
another library…**, which asks the operating system for a folder. A folder
that has never been a library becomes one when opened. The three commands,
`library.recent`, `library.switch` and `library.recent.remove`, are the
application's own: a plugin that could switch libraries could point the window
at any folder on the machine.

Switching writes the choice down and restarts the process. Everything on
screen hangs off the opened library -- its connection, the plugins it
enables, the asset scope granted for its files -- and a restart replaces all
of it correctly by construction, where swapping it under a running window
would be a dozen places to get half right.

Vite uses `strictPort`, so a busy 5173 fails at startup instead of moving to
another port and leaving the window pointed at nothing.

### The installer

`npm run build` leaves `src-tauri/target/release/yukifile.exe` and an NSIS
installer in `target/release/bundle/nsis/`. It is not signed, so Windows asks
before running it. `tauri build` refuses when an `@tauri-apps` package and its
crate differ in minor version, which is why `package.json` holds those to one
minor.

A release build with everything else on the machine open can run out of memory,
and rustc then fails with errors that make no sense, such as a crate it cannot
find. `CARGO_BUILD_JOBS=2` is slower and gets there.
