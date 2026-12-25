# What was done can be undone

Date: 2026-12-25
Status: accepted

## Context

Asking first was the only safety there was. A person who said yes to the wrong
thing had history, which knows what a field used to hold and cannot give back a
forgotten object, a merged term, or a hundred links added to the wrong name.
And a tool that is going to move two hundred files at a press has to be able to
put them back.

## Decision

Every change a person makes is a **deed**: one row in `deeds` holding all the
rows it changed, before and after, and what it did to the disk. Undo walks it
back and marks it undone; redo walks it forward.

- **Watched, not described.** Temporary triggers write down every row a command
  touches, cascades included. No command says how to reverse itself, so a new
  one is undoable the day it is written, and none can forget a table.
- **It refuses to guess.** A deed is walked back only while everything it left
  is still as it left it. Otherwise nothing moves, and the refusal names the
  later deed that is in the way.
- **The disk goes with it.** A file change is a `Step` that knows its reverse.
  Rows change in an open transaction, files move, the commit comes last; a
  refusal anywhere puts both back.
- **One press is one undo.** Where a button takes several commands, they are
  gathered into one deed afterwards.

`Library::act` is the one door for all of it. Settings, a cover the
application found by itself and deciding what is under review are not deeds:
nobody looks for those under "undo".

## What it costs

The last 400 are kept, and one that would weigh over 32 MB is listed without a
way back. Past that a person is looking for a backup
(`2026-12-25_a-backup-is-a-whole-copy.md`).

## Rejected

- **A reverse written by hand for each command.** Shorter to begin with, and
  wrong the first time a table is added.
- **Whole-library snapshots.** They undo everything since, not the one thing.
