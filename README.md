# Yukifile

A library for files and folders on your own disk. It shows them as covers, lets
you filter by what they are, and keeps its record in step when you rename, move
or recycle them.

What a file *is* comes from plugins. The one the project was started for
manages VRChat assets: it finds products in a folder, reads which avatars they
are for and who made them out of the names inside their packages, fetches their
Booth listings, shows what each avatar has to wear, and hands packages to
Unity.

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
`src-tauri/`) run the tests.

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
