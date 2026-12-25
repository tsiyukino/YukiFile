# Files

The Files place, what it can do to the disk, and adding an object by hand.

A scan is one plugin's answer to "what counts as an object here". A person
organising a library has a different answer for different folders, and this is
where they give it. It is also an ordinary file manager, because a library
nobody can tidy from inside goes out of date the first time they tidy it from
outside.

## The parts

| file | does |
|------|------|
| `src/ui/disk.ts` | the comparison: a walked level against the recorded paths |
| `src/ui/Files.tsx` | the place: one folder at a time, marked |
| `src/ui/fileWork.ts` | rename, move, make a folder, recycle, bring in: ask, do, report |
| `src/ui/ask.tsx` | asking a question and waiting for the answer |
| `src/ui/useDrop.tsx` | files dragged onto the window |
| `src/ui/FolderPicker.tsx` | choosing a folder inside the library |
| `src/ui/Inbox.tsx`, `downloads.ts` | the New downloads place, and how a person likes things brought in |
| `src/ui/Tidy.tsx`, `Rescan.tsx`, `Duplicates.tsx`, `Findings.tsx` | the Tidy up place |
| `src/ui/Arrange.tsx`, `pattern.ts` | files put in order by a pattern, and many renamed at once |
| `src/ui/Activity.tsx`, `deeds.ts`, `useDeeds.ts` | the Recent changes place, what each deed is called, undo and redo |
| `src/ui/add.ts`, `AddObject.tsx` | what was chosen and typed, as an object to create |
| `src-tauri/src/files/` | the disk's side of it |
| `src-tauri/src/bridge/files.rs`, `unpack.rs`, `arrange.rs`, `tidy.rs`, `inbox.rs` | the disk and the library's record, together |
| `src-tauri/src/bridge/deeds.rs` | doing something so that it can be undone |

## The place

`fs.walk` with a depth of one beside `path.list`, fetched together, since a
list that marks itself a moment after it draws is one where somebody can add a
recorded file in between.

A row the library holds is marked **recorded** and opens its object. One it
does not hold offers to become one. A folder is entered by clicking it.
**Hide recorded** leaves what is still to be added; the count above keeps
describing the folder and not the toggle.

Right click, and the button at the end of a row, hold everything else: open
with the system's program, show in Explorer, rename, move, recycle. Several
rows can be chosen and moved or recycled together.

## Changing the disk

The rules are in `2026-12-22_the-library-moves-files.md`: nothing overwrites,
nothing deletes, nothing half-arrives, and the disk goes before the table.

| command | does |
|---|---|
| `file.open` | a file, or an archive's member copied out first, with the system's program |
| `file.reveal` | show it in Explorer |
| `file.rename` | a new name in the same folder; returns the new path |
| `file.move` | several into one folder, refused whole on any collision |
| `folder.create` | an empty folder |
| `file.bring` | copy or move from outside the library |
| `file.recycle` | to the recycle bin; `forget` also forgets objects left with nothing |
| `file.duplicates` | groups of identical files, by content |
| `file.arrange` | many files to the places worked out for them, all or none; clears folders that emptied |
| `archive.unpack` | beside itself, as one more place of the same entry; `discard` recycles the archive after |
| `archive.unpacked` | which archives have every file already unpacked, by checksum |
| `folder.empty`, `folder.clear` | folders with no file anywhere in them; clearing them away |
| `inbox.list`, `inbox.held` | what is in the downloads folder; which of it the library has |
| `deed.list`, `deed.flip`, `deed.gather` | what was done; undo or redo one; several made one |

`files/names.rs` refuses what Windows would quietly change: a trailing dot, a
colon, `con`. The same rules apply on every system, so a library can be carried
between them.

A name taken from outside is made free (`outfit (2).zip`) rather than refused,
since somebody dropping twelve files should not be asked twelve times.

A file inside an archive is opened from a copy in the temporary folder, which
is emptied when the application next starts: the program that opened it may
outlive this one.

## Undo

Every command above goes through `Library::act`, which keeps what it did as a
deed (`2026-12-25_what-was-done-can-be-undone.md`). `files/steps.rs` is the
disk's half: each `Step` has a reverse, and a list of them is performed whole
or walked back. Recycled files come back out of the bin.

Ctrl Z and Ctrl Y take the last one, a toast offers its own, and **Recent
changes** lists the last few hundred by day, each with its button. One that
something later stands on is refused, and the refusal names what to undo first.
`deeds.ts` turns a deed into a sentence, by its command.

A press that takes several commands ends with `deed.gather`, which makes one
deed of them (`asOne` in `fileWork.ts`).

## New downloads

What is in the downloads folder that belongs here: files of the kinds this
library is made of, finished, and not in it already. **Show everything** drops
all three. "Already here" is by content when the size matches something, so a
second download under another name is still known. Nothing is watched; the list
is read again when the window is come back to.

What is ticked is brought in one way, remembered for next time: into which
folder, moved or copied, archives kept or unpacked, and what to run after.
The folder is a setting, `inbox`, and the way is `inbox.how`.

## Arranging and renaming

`{category}/{vendor}/{title}` says where things go. The tokens are the fields
and vocabularies the plugins filter by, the title, the file's own name, and `{n}` to
count with. `pattern.ts` works out every move against the disk as it is, and
the list is shown before anything moves; the core does what was listed and
refuses it whole if the disk changed since. Names the disk would refuse become
the nearest it takes. The same page, given a selection in Files, renames within
a folder.

What stays is counted by reason: no category, holds other entries, left with no
name.

## Tidy up

**Archives already unpacked**, **Empty folders** and **Entries with no files**
each find, list with everything ticked, and act on what is left ticked
(`Findings.tsx`). An archive that has an entry of its own hands what is known
about it to its folder's entry before it goes.

Two entries that are one thing are merged from the grid's selection bar
(`objects.merge`): the one kept gains the other's places, values it had none
for, links and members.

**Rescan disk** finds what moved, changed or went away behind the
application's back ([bridge.md](bridge.md), *bridge::rescan*). **Duplicate
files** compares by size, then by the first part, then by content, so most
files are never read. The last copy left in a group cannot be chosen, so no
run of clicks removes the only one. **Find covers** is in [grid.md](grid.md).

## Adding by hand

Two steps, and the second belongs to plugins.

**What is it?** A checkbox per semantic property the plugins declare, from
`picker.choosable`. Factual ones are not offered: a `.pdf` is a pdf without
anybody saying so. Choosing nothing is allowed and records the object as what
it observably is.

**Each plugin asks.** Every chosen property whose plugin has a form gets a
step, in mount order from `picker.formsFor`. The form is handed the path and
hands values back through `onDone`; it never writes. One that refuses stops
the step with its reason. Going back keeps what was typed
(`FormProps.initial`). Where a form did not load, the page says which plugin's
it was and offers to go on; the property is attached with no values.

`add.newObjectFrom` lists every chosen property whether or not its form
returned anything (`2026-09-11_choosing-a-type-is-storable.md`). Values are
nested under their property, so the core spells `paper#1/doi` itself.

After a refusal the page stays, with `problem.describe`'s sentence.

## Forgetting

**Forget** drops what the library knows and leaves the files. It asks first
and says both halves. `object.forget` is `APP_ONLY`: a person deciding is the
review, and a plugin deciding for them is not.
