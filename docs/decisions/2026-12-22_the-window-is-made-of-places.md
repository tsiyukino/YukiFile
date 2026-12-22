# The window is made of places

Date: 2026-12-22
Status: accepted

## Context

The first shell was a header with a Library menu, a view switch and a gear.
Every new capability became another menu row, and a plugin could add to an
object's page but never a page of its own.

## Decision

The window is a sidebar of places, a bar with the search box, and the place.
The places are Library, whatever pages plugins add, Files, Tags and names,
Review, Tidy up and Settings. An object's page opens over the place it was
opened from and Back returns to it unchanged.

A plugin's page (`contributes.views`) sits directly under Library, among the
application's own and drawn the same. That is where a question about the whole
library in one domain goes, such as what an avatar has to wear.

Anything a person can do is a `Command`: a label, an icon and what to run. The
menu, the right click, an object's page and the palette (Ctrl K) draw lists of
them, so an action written once is in all four.

## Language

The application speaks English and Simplified Chinese and follows the system.
The English text is the key, as in gettext, so an untranslated string is
readable. Plugins bring their own words in `labels`. A test lists every string
a dictionary is missing.
