# Installed plugins are plain modules, and trusted

Date: 2026-12-22
Status: accepted

## Context

Every plugin so far was compiled into the application: the manifests were
found on disk but the modules went through Vite. "Extensible" meant "fork it".
A plugin somebody else wrote needs to arrive without a build.

## Decision

An installed plugin is a folder of JavaScript modules under the application's
config directory. The core serves the files over a scheme of its own
(`yukiplugin`), and the page imports them. What a plugin needs from the
application, React included, it imports from one address, `/@yukifile/sdk.js`,
which re-exports what the page put on `globalThis.yukifile`.

It gets the same slots, the same allowlist and the same `press` as a built-in.
`loader.ts` is handed one resolver and cannot tell the two apart.

The manifest carries `api`, the version of this contract. The application skips
a plugin that wants a newer one and says so.

## What it is not

It is not a sandbox. Modules run in the page, so a hostile one could reach
past the props it is given. The manifest's `hosts` and `opens` limit what the
host hands over, and Settings lists them under the plugin. Installing one is
still trusting it, and the dialog that asks says so.

## Alternatives

**An iframe or worker per plugin.** A real wall. Panels would then draw in
frames that share no components, no theme and no layout with the page, and
every call would be a message. Worth revisiting if plugins are ever installed
from a catalogue by people who cannot read them.

**Compiling TypeScript at install.** Shipping a compiler to save an author one
command, and a build that can fail on the user's machine.

**A copy of React in each plugin.** Hooks from a second copy fail at the first
call.

## Consequences

`ui` in the SDK is a contract. Removing a component breaks whoever used it, so
`kit.test.tsx` pins the list. Installing and removing take effect at the next
start, because the page settled its slots against the set it opened with.
