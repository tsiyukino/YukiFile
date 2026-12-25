# The thumbnail grid

What the library holds, as a grid of covers. It is the page whenever the
Library view is showing and no object is open.

`2026-09-01_ui-primer-not-github-clone.md` names the original problem: nobody
could tell what anything was without opening it. So thumbnails are the main
view, with sidebar filtering, designed against the task rather than copied
from a code browser.

## The parts

| file | does |
|------|------|
| `src/ui/ObjectGrid.tsx` | the toolbar, the chips, the two layouts, an empty library |
| `src/ui/useObjects.ts` | the matches, a page at a time |
| `src/ui/Card.tsx` | one card and a grid of them, shared with every page that lists objects |
| `src/ui/ListView.tsx` | the same objects as rows with columns |
| `src/ui/grid.ts` | pure: the placeholder for a missing cover, a card's title, the path under it |
| `src/ui/FilterSidebar.tsx`, `filters.ts` | the groups to narrow by, and what a click changes |
| `src/ui/useObjectMenu.tsx` | the right click |

## Two ways of looking, one query

With nothing chosen the grid is one level of the tree a plugin built: the top,
or inside whatever was opened, with breadcrumbs back up. With anything chosen
in the sidebar or typed in the search box it is flat, across the whole
library, titled **Results**: a match three groupings deep is as much a match
as one at the top. Both are `object.query` (`bridge.md`, *bridge::query*), so
the sort applies to either.

The toolbar sorts by name, newest first or oldest first, and sets the layout:
small, medium or large cards, or a list. The list is for comparing: its
columns are the fields the plugins filter by, their vocabularies and the
fields they named in `columns`. Pages are sixty cards. Reaching the bottom asks
for the next, and a **Show more** button does the same where the observer is
missing.

## The sidebar

One group per field a plugin's manifest names in `facets`, one per vocabulary
a plugin declares, and **Type**, the properties objects carry. Each row is a
value and how many objects show it. A value of nothing, **Not set**, is a row
of its own, which is how a person finds what still needs sorting; a field
nothing holds yet draws no group at all.

Within a group the choices are alternatives, across groups they all apply.
The numbers beside a group are counted with that group's own choices set
aside, so they say what ticking another box there would add. What is chosen
sits at the top of its group and stays there however long the list, and a
choice the counts no longer mention is still drawn, at zero, so it can be
unticked where it was ticked. A group longer than eight rows offers the rest;
one longer than twelve has a box to type into.

Every choice is also a chip above the grid that removes itself, with
**Clear all** beside them.

## An empty library

There is nothing to look at yet, so the page offers what would fill it: the
first library action of each plugin, with what the plugin says it does. After
one that added objects, covers are looked for among just those, so the first
thing a person sees is pictures.

## A card

A cover, the name under it, and under that what the thing is and what it
fits: the values of the fields the plugins filter by (`Clothing · OddmentWorks`)
and the terms it points at (`Airi, Chiffon, Manuka +10`), with the full list
on hover. `object.summaries` returns both when asked for fields and
vocabularies, read the way a page shows them. A card with neither shows its
path instead, which says where a thing is: the least useful thing to say about
it, and the only thing known about some. Small cards leave the terms out.

- **Name.** The bare `title` if somebody typed one, else the first plugin's
  `title` by mount order, else the location's name.
- **Cover.** The same rule for `cover`, through `file.url`, asked once per
  path and kept: covers are stored under a name made from their content, so a
  changed cover is a new path and never a stale entry.
- **A grouping with no cover** borrows up to four covers from what it holds,
  two levels down, as a mosaic: the top of a library is shelves, and a shelf
  is recognised by what is on it.
- **No cover.** The cover is tinted by what the thing is on disk, in Primer's
  display colours, with an icon and a word: a folder, a Unity package, an
  archive, an image, a document, a file, or a group with no location. A grid
  of freshly scanned products still separates packages from archives at a
  glance.

Choosing a card opens the object's page, or goes inside when it holds others.
Inside, an info button beside the trail opens the grouping's own page. Among
results choosing always opens the page, since the question there was which
object. Right click has everything that can be done to it, the same list its
page has.

The last object opened is outlined when the grid comes back, so the eye finds
its place.

## Choosing many

Each card has a box on its cover, shown on hover. Ticking it, or Ctrl- or
Cmd-clicking a card, chooses it; Shift chooses everything between the last
card toggled and this one. Once anything is chosen a plain click chooses too,
as in a photo library, and **Select all N** beside the count, or Ctrl A, takes every
match of the current view, not only the loaded pages. The selection is the
shell's, so it survives paging, other filters and opened objects; Escape or
**Clear selection** lets go of it.

While anything is chosen a bar floats at the bottom of the grid (`Bulk.tsx`):

- **Set {field}…** for each field a plugin filters by: the values already in
  use to pick from, or a new one, or **Clear**.
- **Add {vocabulary}…** and **Remove {vocabulary}…**: a term to point every
  chosen object at, or stop pointing at, with the kind of link (`supports` by
  default).

Each is one command over every chosen object, all or nothing (`bridge.md`,
*bridge::bulk*), and the banner says how many it changed and how many were
already so.

**Merge** and **Arrange…** are on the same bar, and in [files.md](files.md).

## Favourites and saved views

The heart on a card sets the bare field `favourite`, so it can be filtered by,
set in bulk and undone like any other. **Favourites** in the sidebar is that
filter.

**Save this view** beside the filters keeps what is chosen, the search and the
order under a name, in the sidebar with a count. Each is a setting of its own,
`view.<n>`, so two windows saving at once lose nothing (`views.ts`). One that
names a field whose plugin is gone shows what it still can.

## A quick look

The space bar looks at what has the focus or is under the pointer: an entry, a
file, a folder. The arrow keys go on to the next in the order they are drawn,
Backspace goes back out of an archive, and Space or Escape closes it.

Anything that can be looked at carries `data-look` naming it (`look.ts`), so a
plugin's page built from `CardGrid` has this for nothing. What draws the file
is the plugin that declares a preview for its extension
([plugin-sdk.md](plugin-sdk.md)); a folder and an entry are drawn as tiles by
`QuickLook.tsx`.

## Finding covers

**Find covers…**, in the library's menu and under Tidy up, looks through every object that has no
cover from anyone, skipping groupings, which borrow theirs. For each it lists
the pictures in its folder (two levels down), in its archives, and, when
ticked, the previews Unity stores in its packages and in packages inside its
archives, then keeps the one `bestCover` ranks highest
(`src/ui/covers.ts`, `src/ui/coverHunt.ts`):

- a picture beside the product beats a preview inside its package;
- a name that says cover, thumbnail, main, preview, promo, サムネ or 表紙 wins;
- a name that says normal, mask, matcap, emission, texture, readme or licence
  loses, and an object holding nothing better gets no cover at all rather
  than a normal map;
- among previews, a prefab's (the product as worn) beats a material's, which
  beats a texture's;
- shallower and larger break ties.

One object at a time, with a progress bar and **Stop**; an archive that cannot
be read is counted and passed over. The chosen picture goes through
`cover.set` with `found`, which writes it as `found#1/cover`: a source like a
plugin's that always ranks after every plugin's (`store.md`, *found*). A
shop's picture, fetched before or after, is shown instead, and a person's own
pick outranks both. A wrong guess is cleared from the object's page. Running
it twice is harmless: the second run looks only at what the first left
without.
