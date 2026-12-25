# vrchat plugin

`plugins/vrchat/`

The plugin the whole design came out of, built last on purpose. The PDF and
paper plugins exposed defects in the extension points with almost no domain
knowledge in the way; this one carries a lot, and every rule in it is one
that was once got wrong by hand; [scan.md](scan.md) lists the costliest.

## What it contributes

| | |
|---|---|
| properties | `vrchat`, `booth` |
| shared fields | `title`, `price`, `url`, `vendor`, `cover` |
| vocabulary | `avatar`, linked as `owned`, `supports` or `base` |
| page | the wardrobe |
| panels, forms | one each for `vrchat` and `booth` |
| object actions | identify, fetch listing |
| library actions | scan products, identify products, fetch booth listings |
| reaches | `booth.pm`, its shops, `booth.pximg.net`; opens `unitypackage` |
| setting | how many folder levels sit above a product |

| file | does |
|---|---|
| `vrchat.ts` | what counts as a product, and the document a scan proposes |
| `reading.ts` | the names inside a product, three containers deep |
| `spelling.ts`, `roster.ts`, `avatars.json` | whether a name says an avatar, and which avatars there are |
| `identify.ts`, `shelves.json` | what those names add up to |
| `identifying.ts` | doing that for many products and proposing it |
| `booth.ts`, `fits.ts` | what a listing says, and which avatars it says it fits |
| `actions.ts`, `action.ts`, `listings.ts` | the presses |
| `packages.ts`, `panel.tsx` | a product's Unity packages |
| `wardrobe.ts`, `wardrobe-view.tsx` | the wardrobe |

`vrchat` is what a thing is in this library: a category, a vendor, which
avatars it fits. `booth` is where it was bought. They are separate properties
because a product can be sold on two shops and a shop can sell things that are
not VRChat assets; they ship in one plugin because the architecture's own
example does, and splitting them before a second shop exists would be
designing against nothing.

## Fields

| path | holds |
|------|-------|
| `vrchat#1/category` | `Clothing`, `Hair`, … — a string the person chose |
| `vrchat#1/vendor` | the shop or author; shared as `vendor` |
| `vrchat#1/status` | how the identification was made: `confirmed`, `vendor-from-package`, `NOT-FOUND` |
| `booth#1/item_id` | the listing's number, so two spellings of one URL compare equal |
| `booth#1/url` | the canonical page |
| `booth#1/price` | whole yen |
| `booth#1/title` | the shop's title; a source for the shared `title` |

Avatars are edges, not fields. `owned` is what there is a file for, `supports`
is what the shop says it fits, and `base` is the avatar a product is. The first
two are different sets, and which one answers depends on the question.

## The scan: what counts as a product

`productsFrom` in `vrchat.ts`, pure and tested. A product is one folder or one
file. What the scan cannot know is **where products begin**: a folder is a
category holding products or a product holding its own parts, and nothing in
the folder says which. The first version decided by content — a folder with
loose files is a product — and on the real library it made 800 objects of 174
products, because an unpacked package is a folder of folders.

Before anything else, the product's own evidence. A folder that directly holds
`Assets/`, `Packages/` or `ProjectSettings/`, or a model, prefab or material
file, is a Unity layout — an unpacked package or a project — and one thing,
whatever its depth or name. That is what the format is, not a judgement about
meaning. It is the rule VRCAL's scanner arrived at ("engine layouts and loose
model sources prove a product boundary"), and it is what lets
`Bases/Aerin_Ver1.00/` be a product without anyone saying so. `Textures/` is
deliberately not evidence: a category can be called that.

Then the library says, through the plugin's setting `grouping_depth`, drawn in
Settings:

| depth | groupings | a product is |
|-------|-----------|--------------|
| `1` (the default) | the top-level folders | anything directly inside one: `Clothing/outfit/` |
| `2` | two levels | anything at the third: `.LAPWING/Clothes/outfit/` |
| `0` | none | everything at the root |

Every folder down to the grouping depth is a grouping, holding each thing
directly inside it through `contains`. Everything directly below the last
grouping level is a product, whatever is inside it. A file at a grouping level
is a product too, since a file is never a grouping — which is what makes
`_Archive/` forty-two products. The walk reads one level more than the
groupings go and never a product's own parts.

That is a fact about how the person arranged their library, told once, rather
than a guess made per folder. A value that is not a small whole number reads
as one rather than refusing to scan; the settings page shows what is stored.

**Categories nest.** A large library has `NSFW/BDSM/Accessory/`, and a depth
of one read `NSFW/BDSM` as a product holding 21 real ones. So a folder inside
a grouping whose name is one of the plugin's category names (`GROUPING_NAMES`:
the eleven categories plus `BDSM` and `BodyPart`) is a grouping too, at any
depth. That is a judgement by name, and it is allowed where `Texture/` was
not: the list is the person's own, and the question is "is this one of the
folders I sort into", not "what is inside this". A product would have to be
named exactly like a category to be misread, and only when it sits directly
in a grouping.

Finding products reads no archive and judges no folder by its contents. Only
then are the products that were not in the library before read for what they
are. Reading opens every archive, which a second scan of an unchanged library
should not do.

## Identifying

Shops lay a Unity package out the same way,
`Assets/<shop>/<product>/<avatar>/…`, so the names inside one say most of what
a person would type. `reading.ts` lists a product's files, the members of its
zips, and the assets of its packages, including packages inside zips. Nothing
is unpacked. `identify.ts` judges the names:

- **Avatars** are named by package files, folders, prefabs and models. A
  texture's name counts for nothing, and neither do the shared tools a product
  ships with (`shelves.json`), whose folders name their own test avatars.
- **A name is whole pieces.** `spelling.ts` cuts at punctuation, capitals,
  digits and changes of script, so `Sio` is not in `Version` and
  `ForMirelle` is Mirelle. Japanese is looked for inside the text and held to
  what stands on either side.
- **A common word needs company.** An avatar called Mint counts only where one
  with an unmistakable name does too.
- **The vendor** is the folder under `Assets/` that holds at least 60% of the
  package with a product folder below it, unless it is an avatar, a tool or
  part of the product's own name.
- **The category** is the nearest folder above the product spelled like one.
- **A base** is a product in `Bases`: it is one avatar, linked as `base`.

The avatars come from the library's own vocabulary first and then from
`avatars.json`, publicly sold bases with the spellings their products use. The
library's names win, and a starter name joins the vocabulary only once a file
says it, so nobody starts with a list of avatars they have nothing for.

What is found fills blanks only. A name out of a folder is weaker evidence than
a person or a shop, and a review queue full of folder names is one nobody
reads. `2026-12-22_names-inside-packages-are-evidence.md` has the reasoning.

**identify** reads one product again, and **identify products** every one that
still lacks an avatar, a category or a vendor.

A `.rar` or `.7z` cannot be listed. The product's own name is still read, and
the count of archives that could not be is part of what the action reports.

## The wardrobe

The page to open before dressing an avatar. A row of the library's avatars,
those whose base is here first, each with its picture and how many things there
are for it. Below it, what there is on disk by category. What a shop lists for
the avatar and nobody has a file for is a shelf of its own at the end, so
nobody unpacks a zip for nothing.

### Looks

A look is a term in the plugin's `look` vocabulary, and everything in it,
the avatar's base included, points at it with a `worn` link. So the
rest of the application already knows what to do with one: filter by it, rename
it, take a thing out of it on that thing's page.

Ticking products on the wardrobe page and naming them makes one, through
`import.propose` like everything a plugin writes. A look opened is a list to
work down in Unity: for each thing the package for this avatar, or one for
anybody, a button that hands it over, and a tick once the chosen project has
it. The ticks are looked at again whenever the window is come back to.

A look is shown for the avatar whose base is in it. One with no base in it is
shown for every avatar it has something for (`looks.ts`).

## Unity projects

What each project has of the library, and under **In no project** what was never
imported anywhere, with what it cost. `projects.ts` walks the library once for
every package, loose or zipped, and asks each project about all of them
(`2026-12-25_outside-the-library-is-lent-by-folder.md`). What was found last
time is shown at once and each project is looked at again after.

An asset has the GUID its package gave it. 95% of them in a project is
imported, since a readme is often deleted; a third or more is **partly**, which
is another version or half an import; less is what the shop puts in every
package.

An object's panel says which projects have it, from what is already known, with
a button to look properly. Projects Unity Hub does not list are found in the
folder under the plugin's **Folder of Unity projects** setting.

## Spending

The price every product shows, added up by shop, category and avatar, with the
dearest listed (`spending.ts`). It is the price the listing gave when it was
fetched, or what a person typed over it, and the page says so. A product with
no price is never counted as free: how many there are is beside the total, and
is a click away. What fits three avatars counts for each, so those bars do not
add up to the total, which the page says too.

Each chart is a table with a bar drawn in it, so the figures are there to read
and every row leads back to what it counts.

## The forms

**VRChat**: a category, offered from the eleven the first library settled on and
accepting any, starting from the parent folder only when it is spelled like
one of them; and a vendor, free
text. The package panel lists the folders under `Assets/`, where a vendor's
name usually sits, and leaves the conclusion to the person.

**Booth**: a listing in any of the spellings people paste —
`booth.pm/ja/items/N`, `shop.booth.pm/items/N`, or the bare number — a price
in whole yen, and the shop's title. A URL that is not a Booth listing is
refused with its reason rather than dropped.

## The panels

**VRChat**: the Unity packages in the product, loose or in a zip, each with the
avatars it is named after and those whose base is in the library first.
**Import into Unity** hands the package to the program Windows opens it with.
Unity takes it into whichever project is open and asks what to import. Nothing
here writes to a project.

**Booth**: the listing as a link, titled the way the shop titles
it, the shop, the price and the number, or a line saying it is not fetched
yet. Title, price, url, vendor and cover are shared fields, so they are read
from the object's sources attributed to this region (`listingValues`) as well
as its own fields; reading only the region once made the panel say "No
listing recorded." on every product that had one. When the shop is not the
vendor the files or a person gave, the panel says so and that the listing
number may be wrong. Nothing is fetched; `docs.yml` says the network happens
when a person decides.

## Fetch listing

The first thing in the application that reaches the network, and the first
object action. On a `booth` region, **fetch listing** asks Booth for the item
the region names — `item_id`, or the number out of `url` — at
`booth.pm/en/items/<id>.json`, reads the title, the price in whole yen, the
shop's name and the first image out of what comes back (`booth.ts`, tolerant
by design: a field the shop moves costs the field, not the fetch), has the
core store the picture as a cover, and proposes the lot under `booth#1`
through `import.propose`, with the listing's page as `url` and a `supports`
link to each avatar the listing says it fits. `fits.ts` reads those from the
title, what can be bought and the tags, and from the description only when
none of them names one. A value already
there that differs waits in a change set.

The picture is tried at its original size first, since a cover is kept at up
to 512 pixels, then at the 300-pixel size Booth serves for cards. A picture
that will not come is said in the result, with the reason. It was once
swallowed: Booth's pictures are on `booth.pximg.net`, which the manifest did
not name, so every fetch was refused its picture and reported success.

**The shop is checked against the vendor.** A listing number found in a
package's files can be the number of something the package credits, which
files an outfit under another shop's item. When the listing's shop is not the
vendor the files or a person gave, ignoring case, spaces and punctuation, the
result says to check the number; a press on one object still proposes the
values, and the run over the whole library leaves that product alone and names
it.

The press is what lends the plugin the network, for `booth.pm`, `*.booth.pm`
and `booth.pximg.net` as the manifest names them. Nothing on the page reaches outside
until the button is pressed. The matching VRCAL does — scoring a filename
against candidates — is a later rule; this one only has to be right about a
listing whose number is already known.

## Fetch every listing

**Fetch Booth listings**, a library action, presses
**fetch listing** for every Booth listing the library records and has not
fetched yet: each `booth` region with an `item_id` and no `cover` of its own.
One request at a time with a second between them, so a large library's 72 listings
are 72 polite requests rather than a burst. A listing that fails or says
nothing new is counted and passed over, and one whose shop is not the
object's vendor is left alone and named in the result.

`cover` is one of the plugin's shared fields, so the shop's picture is a
source of the object's cover like the person's own and the application's
finds: it outranks a find, and a person's own pick outranks it. A listing
counts as fetched once the shop's cover is among the object's cover sources.

It is also the plugin's one `automatic_actions` entry. Switched on in
settings, it runs by itself when the library opens and after every scan,
import or added object, so a product scanned in with a Booth number gets the
shop's picture as its cover without anyone pressing anything.

## Facets

`facets: ["category", "vendor"]`: the sidebar counts both and narrows the
grid by them, and every card says them under its name. `columns` adds the price to the list
layout.

## What it does not do

It does not search Booth for a product with no listing number. It does not look
at pictures, or inside `.rar` and `.7z`. It does not write to a Unity project.
