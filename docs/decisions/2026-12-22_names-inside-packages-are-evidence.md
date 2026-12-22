# Names inside packages are evidence

Date: 2026-12-22
Status: accepted

## Context

`architecture.md` says the software never guesses what a thing means, and the
first VRChat scan wrote nothing but locations for that reason. The result was a
library of correct, blank cards. Somebody with four hundred products will not
type four hundred avatars.

Unity packages do say. A package lists where each asset goes, and shops lay
that out the same way: `Assets/<shop>/<product>/<avatar>/…`.

## Decision

The VRChat plugin reads names, and only names, and writes what they say through
`import.propose` into blank fields. Rules are ordered so that a wrong answer is
rarer than a missing one:

- An avatar counts when a package file, a folder, a model or a prefab is named
  after it. A texture's name does not count: `Mint.png` is a colour.
- A name is matched by whole pieces, cut at punctuation, capitals, digits and
  changes of script, so `Sio` is not found in `Version`.
- An avatar whose name is an ordinary word counts only beside one that is not.
- A shop is the folder under `Assets/` holding most of the package, if a
  product folder follows it and it is not an avatar or a tool.
- A category is the nearest folder above the product spelled like one.

What is found on disk is linked as `owned`, or `base` when the product is the
avatar. What a shop lists is `supports`. The wardrobe keeps them apart, because
"I can wear this now" and "the shop has a version for it" are different.

## Consequences

The rule in `architecture.md` holds for the core, which still guesses nothing.
A plugin may infer when the inference is its own domain, lands only in blanks,
and carries its reason.

A `.rar` or `.7z` cannot be listed, so only its own name is read. Vendors and
avatars in an unusual layout stay blank, to be typed.
