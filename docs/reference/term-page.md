# Tags and names

The vocabularies a library uses, and everything that points at a name.

`2026-09-01_vocabularies-not-empty-objects.md` says why an avatar is a term
and not an object: most avatars a library refers to are not in it. This place
is the reverse lookup that decision was for, and where the words themselves
are looked after.

## The parts

| file | does |
|------|------|
| `src/ui/vocabulary.ts` | grouping what points at a term by kind |
| `src/ui/Terms.tsx` | the list, a term's page, and the changes to a term |
| `src/ui/TermPicker.tsx` | finding a term by typing, and making it when there is none |
| `src/ui/TermLinks.tsx` | an object's terms, as tokens |
| `src/ui/links.ts` | the kinds of link the plugins declare |
| `src-tauri/src/bridge/terms.rs` | the commands |

## The list

A vocabulary, a box to filter by, and its terms with how many objects each
has. The box matches every spelling, so an avatar is found in whichever script
a person thinks of it in. Typing a name nothing has offers to make it.

Vocabularies come from the terms that exist and from what the plugins declare,
so `tag` is there before the first tag is.

## A term's page

Its name, its other spellings, and one grid of cards per kind of link: "I have
files for it" and "the shop says it fits" are two questions, so they are two
lists. **Show in the grid** narrows the library to it.

- **Rename** keeps the old name as another spelling, so a scan that reads the
  old one still finds it. The id does not change, and nothing is relinked.
- **Add a name** is another spelling, script or nickname. One that already
  belongs to another term is refused with that term's name.
- **Merge into…** moves every link and spelling to the other term.
- **Delete** takes the term and its links. The objects stay.

All of these are `APP_ONLY`. `term.details` and `term.objects` are readable by
plugins, which is how a scan matches a file name against the spellings.

## On an object

A row of tokens for each kind of link in the manifests' `links`. A token
narrows the grid to everything sharing it, its cross takes the link away, and
the button at the end adds one through the picker.
