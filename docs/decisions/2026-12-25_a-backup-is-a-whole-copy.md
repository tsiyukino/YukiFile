# A backup is a whole copy, made without asking

Date: 2026-12-25
Status: accepted

## Context

The files can be downloaded again. What a person said about them, and the
hours it took, is in one database file, on a disk, beside the thing that
writes to it. There was no copy.

## Decision

A copy of the whole database, made through SQLite's own backup so that it is
whole while the library is in use, under `.yukifile/backups/`. It is taken when
the library opens for the first time in a day, before a new version changes the
schema, before going back to an older copy, and when asked.

The ten newest are kept, and one a month for a year. A copy somebody asked for
is never thinned out. The name says when and why, so a folder listing is enough
to choose one without the application.

A library whose database will not open is opened from the newest copy that
does. The damaged file is set aside and never deleted, and the window says what
happened and from when the copy is.

## What it is not

It is not a copy of the files, and it is on the same disk. It answers a mistake
and a damaged file, not a lost drive. The page says what is in it and does not
promise more.

## Rejected

- **Exporting JSON on a schedule.** The export leaves out history, settings and
  deeds, and reading it back is a proposal to review rather than a way back.
- **Copying the file.** With a write in progress that is a copy of half of it.
