# Settings

What a library has decided about itself, and the place that shows it.

## The table

`store::settings`: one table of strings, `key` to `value`, in the library's
own database, so copying the library copies its settings. An empty value
clears a key. The core reads none of them; a setting means whatever its reader
says.

| key | whose |
|---|---|
| `theme`, `language`, `grid.*` | the application's |
| `auto.<plugin>.<action>` | whether an action may run by itself |
| `<plugin id>/<key>` | a plugin's, declared in its manifest |

`vrchat.grouping_depth` is an older spelling the VRChat plugin still reads
when `yukifile.vrchat/grouping_depth` is not set.

## The commands

| command | list | does |
|---------|------|------|
| `setting.get` | plugin | one setting, by key |
| `setting.all` | app only | every setting, for the page |
| `setting.set` | app only | set or clear one |
| `library.info` | app only | where the library is; what is installed, enabled and running |
| `plugins.enable` | app only | which plugins the library runs, or everything |
| `mount.order.set` | app only | the mounts in a new order, every one named |
| `plugin.install`, `plugin.remove` | app only | add a plugin to the machine, or recycle it |
| `plugin.folder.open` | app only | the folder they are in |
| `app.restart` | app only | start again, which is when plugins are read |

A plugin reads settings and cannot write them: one that could would change
what another plugin's scan does.

## The place

`Settings.tsx` reads and writes; each part under `src/ui/preferences/` draws
itself.

**Appearance** (`General.tsx`): the language and the theme. Following the
system clears the key.

**Installed plugins** (`Plugins.tsx`, `PluginCard.tsx`): each plugin with a
switch, what it says about itself, the hosts it goes to, the kinds of file it
opens, its settings and its automatic actions. Switches take effect after a
restart, and a line at the top offers one when something changed. Plugins the
person installed can be removed. What a plugin recorded stays in the library.

**Install a plugin**: from a folder or a zip. It asks first and says that a
plugin is a program. In a library that chose its plugins, the new one is
switched on, since that is what installing it from there means.

**Order of sources** (`Sources.tsx`): whose word wins when two sources fill in
the same field. Every mount is named on every write; one left out would keep
its old position and sit somewhere nobody chose.

**Other settings** (`Advanced.tsx`): whatever is stored that has no control of
its own.

## Pins

Not here, on purpose. A pin is one object's exception to the order of sources,
and it is shown on that object beside the value it changes.
