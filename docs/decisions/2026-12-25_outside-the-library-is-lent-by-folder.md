# Outside the library is lent by folder

Date: 2026-12-25
Status: accepted

## Context

Two useful things to know are outside the root: what is in the downloads
folder, and which Unity projects have a package already. Every path a command
takes is confined to the library, and that rule is worth more than either.

## Decision

The rule stands; two narrow doors are cut beside it.

**Downloads** are for the person only. `inbox.list` lists one folder, the
system's downloads or the one chosen in its place, one level deep. It is
`APP_ONLY`. Nothing is watched and nothing is brought in by itself: a downloads
folder has bank statements in it.

**Unity projects** are for a plugin, on terms. The core finds the projects
Unity Hub lists, and those in a folder the person chose under a setting of kind
`folder`. A plugin is told a project's name, version and when it was last
opened, under a key that means nothing elsewhere. It asks how many of a
package's assets a project has and is answered with two numbers. It never
learns a path, and there is no command that writes to a project.

A setting of kind `folder` is what makes it the person's decision: a plugin
names the setting, and only a person can put a path in it.

## By GUID

A package gives each asset the GUID that Unity keeps in the `.meta` beside it,
through every rename and move. Names were the other candidate, and break on the
first folder a person tidies. Shops put files of their own in every package, so
having one asset says nothing; the plugin calls it imported at 95% and partly
at a third.
