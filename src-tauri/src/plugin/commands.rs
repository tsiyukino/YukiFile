//! What a plugin may ask the core to do.
//!
//! Plugins are TypeScript; the heavy work is not. Scanning, hashing, archive
//! reading and database access are Rust in the core, exposed here as commands
//! a plugin calls. That keeps the barrier to writing a plugin low without
//! paying for it in performance, because a plugin is never the thing doing the
//! scanning.
//!
//! # The surface is a list, not a scattering of annotations
//!
//! Every command a plugin can reach is named in [`ALLOWED`]. Widening what
//! plugins can do is then a diff to one array — visible in review, and checked
//! by `src-tauri/tests/boundary.rs`.
//!
//! Marking functions individually would work as well at runtime and much worse
//! in review: nobody notices one more annotation in a file of forty, and the
//! question "what can a plugin do?" would have no single place to answer it.
//!
//! # What is deliberately absent
//!
//! No command writes a value, an edge or a term directly. A plugin proposes
//! through the import contract and a person reviews, because a plugin quietly
//! overwriting a decision is the failure change sets exist to prevent. Nothing
//! opens a file dialog, spawns a process, or reaches the network: `docs.yml`
//! says network access happens when the user presses a button, and a plugin is
//! not a button.

/// What a command does, so a caller can tell reads from writes without
/// knowing each command.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Effect {
    /// Reads library data or the filesystem. Safe to call freely.
    Read,
    /// Proposes changes for review. Nothing lands without a person.
    Propose,
    /// Writes directly. Only ever on [`APP_ONLY`]: a plugin that could write
    /// without review is the failure change sets exist to prevent.
    Write,
}

/// One thing a plugin may ask for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Command {
    pub name: &'static str,
    pub effect: Effect,
    /// Why a plugin needs it. A command nobody can justify in a sentence is a
    /// command that should not be here.
    pub reason: &'static str,
}

/// Everything a plugin may call. Adding a row widens what every installed
/// plugin can do.
pub const ALLOWED: &[Command] = &[
    Command {
        name: "object.get",
        effect: Effect::Read,
        reason: "a panel renders one object's values",
    },
    Command {
        name: "object.list",
        effect: Effect::Read,
        reason: "a column renders across the objects on screen",
    },
    Command {
        name: "object.flat",
        effect: Effect::Read,
        reason: "resolution runs in the backend because search, sort and export \
                 all need it, and two implementations of one rule drift apart",
    },
    Command {
        name: "object.ids",
        effect: Effect::Read,
        reason: "a grid draws a page of a 1518-object library, not all of it",
    },
    Command {
        name: "plugin.list",
        effect: Effect::Read,
        reason: "the host arbitrates slots from manifests it cannot otherwise see",
    },
    Command {
        name: "mount.order",
        effect: Effect::Read,
        reason: "slot ordering is mount order, which belongs to the library",
    },
    Command {
        name: "object.summaries",
        effect: Effect::Read,
        reason: "a list needs a name and a path per row, not one read per row",
    },
    Command {
        name: "object.query",
        effect: Effect::Read,
        reason: "a sidebar narrows the library by property, field value, term and text",
    },
    Command {
        name: "object.facets",
        effect: Effect::Read,
        reason: "a sidebar shows what there is to choose, with how many of each",
    },
    Command {
        name: "object.edges",
        effect: Effect::Read,
        reason: "a panel shows what an object requires or supports",
    },
    Command {
        name: "term.resolve",
        effect: Effect::Read,
        reason: "a plugin reading filenames maps a spelling to a term",
    },
    Command {
        name: "term.list",
        effect: Effect::Read,
        reason: "a term page lists what a vocabulary holds",
    },
    Command {
        name: "term.details",
        effect: Effect::Read,
        reason: "matching a file name against a vocabulary needs its spellings",
    },
    Command {
        name: "term.vocabularies",
        effect: Effect::Read,
        reason: "a term pane lists what the library holds, not what a manifest \
                 declared -- a large library's avatars arrive by import, not by plugin",
    },
    Command {
        name: "term.objects",
        effect: Effect::Read,
        reason: "the reverse lookup the model exists for: what fits Manuka, \
                 answered from what is owned",
    },
    Command {
        name: "archive.list",
        effect: Effect::Read,
        reason: "listing an archive without unpacking it is the whole reason \
                 a third of a large library is visible",
    },
    Command {
        name: "unitypackage.list",
        effect: Effect::Read,
        reason: "the vendor folder inside a package identified 93 of 174 \
                 products with no network, and a plugin never holds the bytes",
    },
    Command {
        name: "unity.projects",
        effect: Effect::Read,
        reason: "what a package is for is a project; a plugin is told their \
                 names and never where they are",
    },
    Command {
        name: "unity.imported",
        effect: Effect::Read,
        reason: "whether a package was imported yet is what a person asks \
                 before importing it again",
    },
    Command {
        name: "archive.member.url",
        effect: Effect::Read,
        reason: "a readme or a picture is looked at without unpacking what it \
                 came in; like file.url, the plugin gets a URL and no bytes",
    },
    Command {
        name: "unitypackage.previews",
        effect: Effect::Read,
        reason: "Unity already drew a picture of every asset; showing them says \
                 what a package is better than its file names do",
    },
    Command {
        name: "fs.walk",
        effect: Effect::Read,
        reason: "what is on disk is a fact; what counts as an object is not",
    },
    Command {
        name: "path.list",
        effect: Effect::Read,
        reason: "a browser marks what is already recorded before offering to \
                 add it, and a scan can leave those alone",
    },
    Command {
        name: "file.url",
        effect: Effect::Read,
        reason: "a viewer renders a file it is never given the bytes of",
    },
    Command {
        name: "hash.of",
        effect: Effect::Read,
        reason: "a plugin identifying duplicates needs the same hash the core uses",
    },
    Command {
        name: "history.of",
        effect: Effect::Read,
        reason: "a panel shows what changed and when",
    },
    Command {
        name: "import.propose",
        effect: Effect::Propose,
        reason: "the only way a plugin changes anything: it proposes a \
                 document and a person reviews it",
    },
    Command {
        name: "setting.get",
        effect: Effect::Read,
        reason: "a plugin reads its own settings -- how deep its groupings go -- \
                 from the library they shape",
    },
    Command {
        name: "changes.pending",
        effect: Effect::Read,
        reason: "a panel can say that a proposal is waiting on what it draws",
    },
    Command {
        name: "changes.entries",
        effect: Effect::Read,
        reason: "and say which fields the proposal would touch",
    },
];

/// What only the application itself may ask for.
///
/// A second list, and the reason it is second rather than more rows in
/// [`ALLOWED`]: these are things a *person* does through the application's own
/// interface, not things a plugin may do on their behalf. `docs.yml` draws the
/// same line for the network — access happens when the user presses a button,
/// and a plugin is not a button.
///
/// It held `library.scan` until scanning turned out to be the wrong thing for
/// the core to do at all: deciding what counts as an object is domain
/// knowledge, and `docs.yml` says the core has none. That capability stopped
/// existing rather than moving here — a plugin walks with `fs.walk` and submits
/// through `import.propose`.
///
/// What lives here now is the writing a person does. Somebody adding a folder
/// they just found, or undoing a mis-click, is not proposing anything for review
/// — they are the review. A plugin doing the same thing without review is the
/// failure change sets exist to prevent, which is why these are not two more
/// rows in [`ALLOWED`].
pub const APP_ONLY: &[Command] = &[
    Command {
        name: "plugin.install",
        effect: Effect::Write,
        reason: "a person adds a plugin, which is trusting its code; no plugin \
                 may do that for them",
    },
    Command {
        name: "plugin.remove",
        effect: Effect::Write,
        reason: "and takes it away again",
    },
    Command {
        name: "plugin.folder.open",
        effect: Effect::Write,
        reason: "where installed plugins live, for whoever is writing one",
    },
    Command {
        name: "app.restart",
        effect: Effect::Write,
        reason: "plugins and libraries are read once, at the start",
    },
    Command {
        name: "file.open",
        effect: Effect::Write,
        reason: "a person opens a thing with the program they use for it; the \
                 host lends this to a plugin only inside a press",
    },
    Command {
        name: "file.reveal",
        effect: Effect::Write,
        reason: "showing where a thing is, in the system's own file manager",
    },
    Command {
        name: "deed.list",
        effect: Effect::Read,
        reason: "a person looks back over what was done to the library",
    },
    Command {
        name: "deed.flip",
        effect: Effect::Write,
        reason: "and undoes it, or does it again",
    },
    Command {
        name: "deed.gather",
        effect: Effect::Write,
        reason: "one press that took several commands is one thing to undo",
    },
    Command {
        name: "file.rename",
        effect: Effect::Write,
        reason: "a person renames a file where the library can follow it",
    },
    Command {
        name: "file.move",
        effect: Effect::Write,
        reason: "and moves it, keeping what was written about it",
    },
    Command {
        name: "archive.unpack",
        effect: Effect::Write,
        reason: "a person unpacks an archive beside itself, as one more place of the same thing",
    },
    Command {
        name: "archive.unpacked",
        effect: Effect::Read,
        reason: "archives whose whole content already lies unpacked are spare",
    },
    Command {
        name: "folder.empty",
        effect: Effect::Read,
        reason: "folders with nothing in them, for a person to clear away",
    },
    Command {
        name: "folder.clear",
        effect: Effect::Write,
        reason: "and clearing them away",
    },
    Command {
        name: "object.placeless",
        effect: Effect::Read,
        reason: "entries whose files are gone, for a person to decide about",
    },
    Command {
        name: "objects.forget",
        effect: Effect::Write,
        reason: "letting go of many entries at once",
    },
    Command {
        name: "objects.merge",
        effect: Effect::Write,
        reason: "two entries turn out to be one thing",
    },
    Command {
        name: "file.arrange",
        effect: Effect::Write,
        reason: "many files go where a pattern puts them, all of them or none",
    },
    Command {
        name: "folder.create",
        effect: Effect::Write,
        reason: "somewhere to move things to",
    },
    Command {
        name: "file.bring",
        effect: Effect::Write,
        reason: "a download arrives in the library without a trip through \
                 the file manager",
    },
    Command {
        name: "file.recycle",
        effect: Effect::Write,
        reason: "throwing a thing away, to the recycle bin and never past it",
    },
    Command {
        name: "file.duplicates",
        effect: Effect::Write,
        reason: "reads every file that shares a size with another, which is \
                 minutes of disk a person should have asked for",
    },
    Command {
        name: "term.create",
        effect: Effect::Write,
        reason: "a person adds a word to sort by",
    },
    Command {
        name: "term.rename",
        effect: Effect::Write,
        reason: "and changes their mind about its spelling",
    },
    Command {
        name: "term.alias.add",
        effect: Effect::Write,
        reason: "another spelling that means the same term",
    },
    Command {
        name: "term.alias.remove",
        effect: Effect::Write,
        reason: "and one that does not after all",
    },
    Command {
        name: "term.merge",
        effect: Effect::Write,
        reason: "two terms that turned out to be one",
    },
    Command {
        name: "term.forget",
        effect: Effect::Write,
        reason: "a term nobody wants, with what pointed at it",
    },
    Command {
        name: "object.create",
        effect: Effect::Write,
        reason: "a person says what a new object is and where it sits;                  nothing proposes it because they are the one deciding",
    },
    Command {
        name: "object.forget",
        effect: Effect::Write,
        reason: "the counterpart to creating one — a library where every                  mistake is permanent is one nobody will risk organising",
    },
    Command {
        name: "object.value.set",
        effect: Effect::Write,
        reason: "a person changing a field is the decision; the history \
                 records it as theirs",
    },
    Command {
        name: "object.property.add",
        effect: Effect::Write,
        reason: "saying what an object is, after it was made",
    },
    Command {
        name: "object.property.remove",
        effect: Effect::Write,
        reason: "undoing that, without losing what was typed under it",
    },
    Command {
        name: "object.edge.add",
        effect: Effect::Write,
        reason: "a person saying what an object fits, requires or contains",
    },
    Command {
        name: "object.edge.remove",
        effect: Effect::Write,
        reason: "and unsaying it",
    },
    Command {
        name: "object.path.add",
        effect: Effect::Write,
        reason: "a folder and the zip it came from are one thing in two places",
    },
    Command {
        name: "object.path.move",
        effect: Effect::Write,
        reason: "a rescan's candidate, once the person says it moved: the same \
                 location under a new path, with what was known about it kept",
    },
    Command {
        name: "object.path.remove",
        effect: Effect::Write,
        reason: "a location that was never this object's, or is no longer",
    },
    Command {
        name: "objects.field.set",
        effect: Effect::Write,
        reason: "a person sorting many objects at once sets one field on all of them",
    },
    Command {
        name: "objects.edge.add",
        effect: Effect::Write,
        reason: "a person says many objects point at the same thing, at once",
    },
    Command {
        name: "objects.edge.remove",
        effect: Effect::Write,
        reason: "and takes it back for all of them",
    },
    Command {
        name: "setting.all",
        effect: Effect::Write,
        reason: "the settings page lists what the library decided",
    },
    Command {
        name: "setting.set",
        effect: Effect::Write,
        reason: "a plugin that could write settings could change what another \
                 plugin's scan does",
    },
    Command {
        name: "library.info",
        effect: Effect::Write,
        reason: "what is installed, what this library runs, and where it is",
    },
    Command {
        name: "library.recent",
        effect: Effect::Write,
        reason: "the libraries this machine opened before, for the picker",
    },
    Command {
        name: "library.recent.remove",
        effect: Effect::Write,
        reason: "taking a library off the picker's list",
    },
    Command {
        name: "library.switch",
        effect: Effect::Write,
        reason: "which library the window shows is the person's choice, and a \
                 plugin that could make it could point the window anywhere",
    },
    Command {
        name: "plugins.enable",
        effect: Effect::Write,
        reason: "a library says which plugins it uses; a plugin may not say it \
                 for another",
    },
    Command {
        name: "mount.order.set",
        effect: Effect::Write,
        reason: "the one library-wide rule, changed by the person it belongs to",
    },
    Command {
        name: "library.export.file",
        effect: Effect::Write,
        reason: "the library as a document, to a file the person chose in a \
                 dialog; the path is theirs, not a plugin's",
    },
    Command {
        name: "library.import.file",
        effect: Effect::Write,
        reason: "a document from a file the person chose, through the same \
                 review every import gets",
    },
    Command {
        name: "http.get",
        effect: Effect::Write,
        reason: "the network is reached when a person presses a button; the \
                 host lends this to a plugin only inside such a press, and \
                 only for the hosts its manifest named",
    },
    Command {
        name: "cover.fetch",
        effect: Effect::Write,
        reason: "a shop's picture stored as a cover, for a plugin to propose \
                 the path under its own property",
    },
    Command {
        name: "cover.set",
        effect: Effect::Write,
        reason: "a person picks the picture that stands for a thing; the bytes \
                 never pass through a plugin",
    },
    Command {
        name: "inbox.list",
        effect: Effect::Read,
        reason: "a person picks from what they downloaded; the folder is \
                 outside the library, where no plugin may look",
    },
    Command {
        name: "inbox.held",
        effect: Effect::Read,
        reason: "and sees which of it the library has already",
    },
    Command {
        name: "backup.list",
        effect: Effect::Read,
        reason: "the settings page lists the copies there are to go back to",
    },
    Command {
        name: "backup.take",
        effect: Effect::Write,
        reason: "a person is about to try something large",
    },
    Command {
        name: "backup.restore",
        effect: Effect::Write,
        reason: "a person goes back to an earlier copy of the whole library",
    },
    Command {
        name: "backup.remove",
        effect: Effect::Write,
        reason: "and throws away a copy that is not worth its space",
    },
    Command {
        name: "backup.recovered",
        effect: Effect::Read,
        reason: "a library opened from a copy because its own database was \
                 damaged has to say so",
    },
    Command {
        name: "library.reconcile",
        effect: Effect::Write,
        reason: "a person moved, renamed or deleted things since the last look, \
                 and the library should say where they are now",
    },
    Command {
        name: "changes.accept",
        effect: Effect::Write,
        reason: "deciding one proposed entry is the review itself; a plugin \
                 accepting its own proposal would make the review a formality",
    },
    Command {
        name: "changes.accept.additions",
        effect: Effect::Write,
        reason: "fill in what is missing without touching a single decision \
                 already made",
    },
    Command {
        name: "changes.accept.all",
        effect: Effect::Write,
        reason: "take or leave a whole set, when it was read as a whole",
    },
    Command {
        name: "changes.apply",
        effect: Effect::Write,
        reason: "write what was accepted, all of it or none of it",
    },
];

/// Whether a name is on either list.
pub fn is_known(name: &str) -> bool {
    is_allowed(name) || APP_ONLY.iter().any(|command| command.name == name)
}

/// Whether a name is on the list.
pub fn is_allowed(name: &str) -> bool {
    ALLOWED.iter().any(|command| command.name == name)
}

/// One command's entry, if it has one.
pub fn lookup(name: &str) -> Option<&'static Command> {
    ALLOWED.iter().find(|command| command.name == name)
}

/// Commands that change something, for a host that wants to confirm before
/// letting a plugin run one.
pub fn proposing() -> impl Iterator<Item = &'static Command> {
    ALLOWED.iter().filter(|command| command.effect == Effect::Propose)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_on_the_list_is_allowed() {
        assert!(is_allowed("archive.list"));
        assert!(is_allowed("import.propose"));
    }

    #[test]
    fn anything_not_on_the_list_is_refused() {
        // The point of a list rather than a scattering of annotations: what a
        // plugin cannot do is everything nobody wrote down.
        for name in ["fs.write", "process.spawn", "http.get", "values.overwrite", ""] {
            assert!(!is_allowed(name), "{name} was allowed");
        }
    }

    #[test]
    fn no_command_writes_directly() {
        // A plugin quietly overwriting a decision is the failure change sets
        // exist to prevent, so the only way a plugin changes anything is by
        // proposing.
        let writes: Vec<&str> = ALLOWED
            .iter()
            .filter(|c| c.effect == Effect::Propose)
            .map(|c| c.name)
            .collect();

        assert_eq!(writes, ["import.propose"], "something else can change data");
    }

    #[test]
    fn nothing_reaches_the_network_or_the_process_table() {
        // docs.yml: network access happens when the user presses a button,
        // and a plugin is not a button.
        for command in ALLOWED {
            for forbidden in ["http", "fetch", "net", "spawn", "exec", "shell"] {
                assert!(
                    !command.name.contains(forbidden),
                    "{} looks like it reaches outside",
                    command.name
                );
            }
        }
    }

    #[test]
    fn names_are_unique() {
        let mut seen = std::collections::BTreeSet::new();
        for command in ALLOWED {
            assert!(seen.insert(command.name), "{} is listed twice", command.name);
        }
    }

    #[test]
    fn a_command_can_be_looked_up_with_its_reason() {
        let command = lookup("archive.list").expect("listed");
        assert_eq!(command.effect, Effect::Read);
        assert!(command.reason.contains("unpacking"));
    }

    #[test]
    fn an_unlisted_lookup_finds_nothing() {
        assert!(lookup("fs.write").is_none());
    }

    #[test]
    fn proposing_commands_can_be_singled_out() {
        // A host that wants to confirm before letting a plugin change
        // anything needs to know which commands those are without knowing
        // each command.
        assert_eq!(proposing().count(), 1);
    }

    #[test]
    fn no_plugin_command_writes_without_review() {
        // The rule that caught a design error: library.scan was written onto
        // ALLOWED first, and this refused it. Scanning writes directly, so
        // either it goes through review -- which would make a first scan 1518
        // confirmations -- or it is not something a plugin may do. It is the
        // second.
        for command in ALLOWED {
            assert_ne!(
                command.effect,
                Effect::Write,
                "{} writes directly and is on the plugin list",
                command.name
            );
        }
    }

    #[test]
    fn the_two_lists_do_not_overlap() {
        // A command on both would make "who may call this" a question with two
        // answers, which is the confusion the split exists to remove.
        for app in APP_ONLY {
            assert!(
                !is_allowed(app.name),
                "{} is on both lists",
                app.name
            );
        }
    }

    #[test]
    fn everything_app_only_says_why_it_is_there() {
        for command in APP_ONLY {
            assert!(!command.reason.trim().is_empty(), "{} has no reason", command.name);
            assert!(!command.name.trim().is_empty(), "a command has no name");
        }
    }

    #[test]
    fn the_network_is_the_applications_and_never_a_plugins() {
        // docs.yml: the network is reached when the user presses a button.
        // The command exists, on the list only the application may call,
        // and the host lends it for the duration of a press. A plugin
        // command named for the network would fail the test above this
        // one, which is the point of that test.
        assert!(!is_allowed("http.get"));
        assert!(APP_ONLY.iter().any(|c| c.name == "http.get"));
    }

    #[test]
    fn a_listed_command_is_known_and_nothing_else_is() {
        assert!(is_known("archive.list"));
        assert!(!is_known("fs.write"));
    }

    #[test]
    fn scanning_is_not_a_capability_any_more() {
        // It was on APP_ONLY until deciding what counts as an object turned
        // out to be domain knowledge the core has none of. A plugin walks
        // through fs.walk and submits through import.propose instead, so this
        // is not a command that moved -- it is one that stopped existing.
        assert!(!is_known("library.scan"));
        assert!(is_allowed("fs.walk"));
        assert!(is_allowed("import.propose"));
    }

    #[test]
    fn walking_reads_and_does_not_write() {
        // The split that makes the rest of it work: the core observes, the
        // plugin concludes, and a person reviews the conclusion.
        assert_eq!(lookup("fs.walk").expect("listed").effect, Effect::Read);
    }
}
