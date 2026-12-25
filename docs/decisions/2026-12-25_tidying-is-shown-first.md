# Tidying is shown before it is done

Date: 2026-12-25
Status: accepted

## Context

The library knows what a thing is, who made it and what it is for, and that is
most of what a person needs to put files in order. It also knows when an
archive has been unpacked beside itself, or an entry has lost its files. Doing
something about any of it means moving or discarding many things at once, on a
guess about what the person meant.

## Decision

Everything of this kind works the same way: find, list, let the person untick,
do all of it or none, one undo.

- **Arranging** takes a pattern, `{category}/{vendor}/{title}`, and lists every
  move before one is made. The page works the answers out and the core does
  exactly what was shown. It never overwrites, and it leaves alone what the
  pattern has no answer for and folders that hold other entries. Those are
  counted by reason, so "not moved" is never a mystery.
- **Spare archives** are only those whose every file lies unpacked, by
  checksum. "A folder of the same name" is not evidence.
- **Unpacking** makes the folder one more place of the same entry, since an
  outfit and the zip it came in are one thing. A member that would land outside
  is a refusal of the whole archive.
- **Merging** two entries keeps everything both knew.

What leaves goes to the recycle bin, as before.

## Which files are archives

A plugin's `archives` says so. The core unpacks what it is handed and knows no
extension.
