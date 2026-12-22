# The library moves files

Date: 2026-12-22
Status: accepted

## Context

Until now the application only recorded where things are. Renaming or moving
meant doing it in Explorer and rescanning, and a rescan can only prove a move
when it has a hash on both sides. A file manager that cannot move a file loses
track of things precisely when a person tidies.

## Decision

`files/` changes the disk and `bridge/files.rs` keeps the record in step, so a
file moved from inside the application is never a guess. Three rules hold
throughout:

- Nothing overwrites. A collision is refused and names what is in the way. A
  move of several is checked whole before the first one goes.
- Nothing deletes. What leaves goes to the recycle bin.
- Nothing half-arrives. A copy from outside is staged under `.yukifile/` and
  moved into place when it is complete.

The disk goes first and the table second. If the table refuses, the next rescan
finds a move it can work out. The other order would leave the library sure of a
file that is not there.

All of it is `APP_ONLY`. A plugin can propose what a thing is, and cannot move
it.

## Folders and what they hold

A scan records that a folder contains what lies in it, as an edge. A move
changes what lies where, so `store::filing` moves that edge too, for a rename,
a move, a corrected location and a rescan alike. Only an edge from the object
at the old folder is touched. A collection made by hand keeps its members
wherever their files go.
