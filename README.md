# Yukifile

A library for files and folders on your own disk. It shows them as covers, lets
you filter by what they are, and keeps its record in step when you rename, move
or recycle them.

- **Look before opening.** Space shows a picture, a text, a PDF, a 3D model, a
  recording, or what is in a zip or a Unity package, without unpacking it.
- **Undo anything**, files included, with Ctrl+Z or from the list of recent
  changes.
- **Put files in order** by a pattern such as `{category}/{vendor}/{title}`,
  seeing every move before it is made.
- **Pick from new downloads**: what belongs here and is not here yet, brought in
  and unpacked in one press.
- **Tidy up** duplicates, archives already unpacked, empty folders, and entries
  whose files are gone.
- **Go back.** The library's record is backed up every day, and a damaged one
  opens from its newest backup.

What a file *is* comes from plugins. The one the project was started for
manages VRChat assets: it finds products in a folder, reads which avatars they
are for and who made them out of the names inside their packages, fetches their
Booth listings, shows what each avatar has to wear, keeps looks, hands packages
to Unity, and says which project has what and what was never used.

Windows, in English and Simplified Chinese. Everything is local; the network is
used when you press something that needs it, or switch on an action that does.

## Running it

```bash
npm install
npm run dev              # a scratch library
npm run dev:lib -- path  # a folder of your own
npm run build            # the program and an installer
```

It needs Node and a Rust toolchain. `npm test` and `cargo test` (in
`src-tauri/`) run the tests. Every pull request runs them on Windows and keeps
an installer to try.

A library is any folder. Its record is kept in `.yukifile/` inside it, so
copying the folder copies the library.

## Plugins

Install one from Settings, from a folder or a zip. A plugin is a program that
runs inside the window, so install what you trust.

To write one, copy [examples/disk-use](examples/disk-use) and read
[docs/reference/plugin-sdk.md](docs/reference/plugin-sdk.md). It needs no build
step.

## The rest

[docs/index.md](docs/index.md) lists the design, the decisions behind it and
the reference for each part.
