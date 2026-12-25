# A preview is asked about a file

Date: 2026-12-25
Status: accepted

## Context

Looking at something meant opening its page, or another program. The question
is usually smaller: is this the one? A viewer cannot answer it. It belongs to
an object and is keyed by a property, and the thing under the pointer may be a
file no entry holds, or one inside a zip.

## Decision

A new slot, `previews`, from a file extension to a module. The space bar looks
at whatever has the focus or is under the pointer; the arrow keys go to the
next. A preview is given the file, a way to a URL for it, and room to draw.

- **It says nothing about objects**, so the same one draws a file on disk, a
  member of a zip, and a file of an entry.
- **It can go inwards.** An archive's preview lists its members and asks for
  one to be looked at; that is copied out to a temporary folder when it is
  asked for and not before.
- **The application draws the frame**: the name, the way back, the count, the
  arrows. A plugin that throws loses its own room and nothing else.

`look`, `model`, `pdf`, `archive` and `unitypackage` ship with previews.
Unity's own pictures of the assets in a package are read out of it, since Unity
already drew them.

## Rejected

- **Letting viewers take a file.** Two meanings for one slot, and every viewer
  written so far would have to handle having no object.
