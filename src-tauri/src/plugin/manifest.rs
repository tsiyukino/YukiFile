//! What a plugin declares.
//!
//! A manifest is the whole of what the core knows about a plugin. There is no
//! registration call, no init hook that reaches into the core, and no way for
//! a plugin to describe itself other than this.
//!
//! # Dependencies name properties, never plugins
//!
//! An AI-summary plugin for VRChat requires the `vrchat` property, and
//! whichever plugin provides it satisfies that. [`Requires`] has no field that
//! could hold a plugin id, so the rule is not one anybody has to remember.
//!
//! # UI contributions are keyed by property
//!
//! A plugin does not say where on screen it wants to be; it says which
//! property it is scoped to, and the core places that property's region. Two
//! plugins can no more collide than two properties can, and ordering falls out
//! of mount order, which already exists.
//!
//! Visibility follows from the same key: a contribution appears when the
//! object carries the property. Panels, actions and columns need no separate
//! rule.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// A plugin's declaration.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Manifest {
    /// `yukifile.vrc`, `com.example.epub`. Unique among loaded plugins.
    pub id: String,

    /// The directory this manifest was read from, relative to `plugins/`.
    ///
    /// Filled in by discovery rather than declared: a manifest saying where
    /// it lives could say something false, and the loader needs the truth to
    /// resolve `./panel` against the right place.
    ///
    /// Empty for a manifest built in memory, which is what tests do.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub directory: String,

    /// Where this plugin came from, which decides who loads its modules.
    /// Filled in by discovery, for the reason `directory` is.
    #[serde(default)]
    pub origin: Origin,

    /// What the plugin is called, for a person. The id when it does not say.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub version: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,

    /// The host contract this plugin was written against. A plugin asking for
    /// a newer one is skipped with that reason rather than loaded to fail at
    /// the first prop it does not get.
    #[serde(default = "first_api")]
    pub api: u32,

    #[serde(default)]
    pub contributes: Contributes,
    #[serde(default)]
    pub requires: Requires,

    /// Translations of the words this manifest shows people -- its name, its
    /// action, view and setting labels -- by language and then by the word as
    /// written here. A word with no entry is shown as it is.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub labels: BTreeMap<String, BTreeMap<String, String>>,
}

/// The newest host contract this build offers.
pub const API: u32 = 1;

fn first_api() -> u32 {
    1
}

/// Where a plugin came from.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Origin {
    /// Compiled into the application.
    #[default]
    BuiltIn,
    /// Put in the plugins folder by the person.
    Installed,
}

/// One thing about a plugin the person decides, drawn on the settings page.
///
/// Declared rather than drawn by the plugin, so every plugin's settings look
/// and behave the same and a plugin needs no code to have one. The value is
/// kept in the library's settings under `<plugin id>/<key>`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Setting {
    pub key: String,
    pub label: String,
    #[serde(default)]
    pub kind: SettingKind,
    /// What a plugin should assume when the person has said nothing. Shown,
    /// not stored: an untouched setting follows the plugin's own default when
    /// an update changes it.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub default: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub help: String,
    /// The choices, when `kind` is `choice`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SettingKind {
    #[default]
    Text,
    Number,
    /// `on`, or nothing.
    Toggle,
    Choice,
    /// A folder on this computer, chosen in the system's own dialog. Naming
    /// one lets the core look there on the plugin's behalf; the plugin still
    /// reads nothing in it.
    Folder,
}

/// What a plugin adds.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Contributes {
    /// Semantic properties this plugin defines: `vrchat`, `booth`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub properties: Vec<String>,

    /// Fields that contribute to a shared concept rather than staying this
    /// plugin's own. Empty means isolation, which is the safe default: a
    /// plugin whose fields compete by accident changes values on objects the
    /// user never touched.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub shared: Vec<String>,

    /// Controlled name lists: `avatar`, `author`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub vocabularies: Vec<String>,

    /// Vocabulary to the kinds of link an object may have to its terms, the
    /// usual one first: `avatar` to `supports` and `owned`. What a person is
    /// offered when they point an object at a term; `kind` stays free text in
    /// storage, so an import may still write another.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub links: BTreeMap<String, Vec<String>>,

    /// Extension to the factual properties it brings, so the core holds the
    /// matching and none of the extensions.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub file_types: BTreeMap<String, Vec<String>>,

    /// Property to the panel module rendered in its region.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub panels: BTreeMap<String, String>,

    /// Property to the actions offered on objects carrying it.
    ///
    /// Actions reach the user through the context menu and the command
    /// palette, which sit outside any layout — so a plugin owning an object's
    /// page cannot strand another plugin's actions.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub actions: BTreeMap<String, Vec<String>>,

    /// The module holding this plugin's object actions.
    ///
    /// One module for all of them, as with library actions: a fetch and an
    /// export of the same object are two entry points into one body of
    /// knowledge.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub action_module: String,

    /// Hosts this plugin's actions may reach: `booth.pm`, `*.booth.pm`.
    ///
    /// The network is lent to a plugin only inside an action a person
    /// pressed, and only for these. A plugin naming none reaches nothing.
    /// Declared rather than discovered so that what a plugin can talk to is
    /// one line in review.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hosts: Vec<String>,

    /// Fields worth filtering the library by: `category`, `vendor`.
    ///
    /// The sidebar lists each one's values with a count, and choosing a value
    /// narrows the grid. The core counts what objects hold; which fields mean
    /// something to a person browsing is this plugin's knowledge, so the
    /// plugin names them. A field with a thousand distinct values is a bad
    /// facet, and only the plugin knows which fields are like that.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub facets: Vec<String>,

    /// Library actions that may run without a press, once a person says so.
    ///
    /// Each must also be one of `library_actions`. Listing one here does not
    /// make it run: a library runs it only after a person switches it on in
    /// settings, and the switch is the consent the press used to be
    /// (`2026-11-02_a-switch-can-stand-for-a-press.md`). The network it is
    /// lent is still only `hosts`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub automatic_actions: Vec<String>,

    /// Property to the full-screen viewer module.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub viewers: BTreeMap<String, String>,

    /// Extension to the module that draws one file of that kind, on its own.
    ///
    /// A viewer belongs to an object and is keyed by what the object is. This
    /// is asked about a file, which may be no object at all, or be inside an
    /// archive, so the extension is all there is to key it by.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub previews: BTreeMap<String, String>,

    /// Property to the list columns it offers.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub columns: BTreeMap<String, Vec<String>>,

    /// Property to the module asking for what it needs when an object is made.
    ///
    /// The only slot that draws before its object exists. Every other one is
    /// visible because the object carries the property; here the person has
    /// just said it will, and nothing has been written yet. A `paper` form
    /// asks for a DOI, and knowing what a DOI is belongs to that plugin and
    /// nowhere near the core.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub forms: BTreeMap<String, String>,

    /// Actions that belong to the library rather than to any object.
    ///
    /// Scanning, importing and exporting are the shape: they act on the
    /// library as a whole, and there is no object to hang them on. A fresh
    /// library has no objects at all, so an action keyed to a property would
    /// be unreachable exactly when it is most needed.
    ///
    /// Deliberately not keyed by property, which means it skips the scoping
    /// check every other contribution goes through. That check asks "does this
    /// plugin have a relationship with the region it wants to draw in", and a
    /// library action draws in no region — there is nothing to be scoped to.
    /// The permission question it answers instead is whether the plugin is
    /// installed at all.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub library_actions: Vec<String>,

    /// The module holding this plugin's library actions.
    ///
    /// One module for all of them rather than one per action: they share
    /// whatever the plugin knows, and a scan and an export of the same library
    /// are two entry points into one body of knowledge.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub library_action_module: String,

    /// Whole pages this plugin adds beside the grid, by the name shown in the
    /// sidebar, each with the module that draws it. Not keyed by property: a
    /// page about every object belongs to the library, as a library action
    /// does.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub views: BTreeMap<String, String>,

    /// The picture beside a page's name in the sidebar, by the page's name:
    /// one of those the window has, listed in `docs/reference/plugin-sdk.md`.
    /// A name it does not have gets the plain one, so a plugin written for a
    /// later version still runs on this one.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub view_icons: BTreeMap<String, String>,

    /// What the person can set about this plugin.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub settings: Vec<Setting>,

    /// File extensions this plugin may ask the host to open with the system's
    /// program for them, inside a press. The counterpart of `hosts`: starting
    /// another program is as much a way out as the network is.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub opens: Vec<String>,

    /// File extensions that are archives the core can unpack. The core reads
    /// whatever it is handed; which files to hand it is a plugin's knowledge.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub archives: Vec<String>,
}

/// What a plugin needs from whoever provides it.
///
/// Properties only. There is deliberately no field for a plugin id: naming one
/// would tie a plugin to an implementation rather than to the contract it
/// actually depends on, and make the two impossible to swap.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Requires {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub properties: Vec<String>,
}

/// Why a manifest was refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ManifestError {
    Malformed(String),
    /// The id is empty or not a usable name.
    BadId(String),
    /// Written for a host newer than this one.
    NewerApi(u32),
    /// A contribution is keyed by a property this plugin neither declares nor
    /// requires.
    ///
    /// Contributing into a property's region is how a plugin gets there, and
    /// requiring that property is the ticket. Without the check, a plugin
    /// could put a panel in a region it has no relationship to.
    UnscopedContribution { slot: &'static str, property: String },
    /// A reserved name a plugin may not use.
    Reserved(String),
    /// A module specifier carries a file extension.
    ///
    /// Which extension a module has on disk is the resolver's business. A
    /// manifest naming `./panel.js` is a manifest that has to change when the
    /// build output changes, and the two have no reason to be coupled.
    ExtensionInSpecifier { slot: &'static str, specifier: String },
}

impl std::fmt::Display for ManifestError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Malformed(detail) => write!(f, "cannot read manifest: {detail}"),
            Self::BadId(id) => write!(f, "{id:?} is not a usable plugin id"),
            Self::NewerApi(api) => write!(
                f,
                "needs plugin contract {api}, and this version of the application offers {API}"
            ),
            Self::UnscopedContribution { slot, property } => write!(
                f,
                "contributes a {slot} to {property:?}, which this plugin neither \
                 declares nor requires"
            ),
            Self::Reserved(name) => write!(f, "{name:?} is reserved"),
            Self::ExtensionInSpecifier { slot, specifier } => write!(
                f,
                "the {slot} module {specifier:?} names a file extension; leave it \
                 off and let the loader resolve it"
            ),
        }
    }
}

impl std::error::Error for ManifestError {}

/// Namespaces the core keeps for itself, from `store::path`.
///
/// Read from there rather than repeated here: the list is the core's schema,
/// and a second copy is one that disagrees with the first eventually.
use crate::store::path::RESERVED;

/// Whether a specifier's last segment carries a file extension.
///
/// Only the last segment is examined, and only after the leading `./` or
/// `../` is stepped over: `./panels/v1.2/Booth` has a dot in a directory name
/// and names no extension, while `../panel` is dots that are path syntax. What
/// this refuses is `panel.js` -- a trailing dot followed by something that
/// looks like an extension rather than part of a name.
fn names_an_extension(specifier: &str) -> bool {
    let last = specifier.rsplit('/').next().unwrap_or(specifier);

    // `.`, `..` and a leading dot are path syntax or a hidden-file convention,
    // not an extension.
    let name = last.trim_start_matches('.');
    let Some((_, extension)) = name.rsplit_once('.') else {
        return false;
    };

    // A version fragment (`Panel.v2`) is part of the name. An extension is
    // short and alphanumeric, which is what distinguishes `.js` from `.v2`
    // only imperfectly -- so the test is narrower: an extension the loader
    // could plausibly be resolving.
    matches!(
        extension.to_ascii_lowercase().as_str(),
        "js" | "mjs" | "cjs" | "jsx" | "ts" | "mts" | "cts" | "tsx" | "json" | "wasm"
    )
}

impl Manifest {
    /// Read and check a manifest.
    pub fn parse(json: &str) -> Result<Self, ManifestError> {
        let manifest: Self = serde_json::from_str(json)
            .map_err(|error| ManifestError::Malformed(error.to_string()))?;
        manifest.check()?;
        Ok(manifest)
    }

    /// Everything wrong with a manifest, or nothing.
    pub fn check(&self) -> Result<(), ManifestError> {
        if self.id.trim().is_empty() || self.id.contains(char::is_whitespace) {
            return Err(ManifestError::BadId(self.id.clone()));
        }
        if self.api > API {
            return Err(ManifestError::NewerApi(self.api));
        }

        for property in &self.contributes.properties {
            if RESERVED.contains(&property.as_str()) {
                return Err(ManifestError::Reserved(property.clone()));
            }
        }
        for extension in self.contributes.file_types.keys()
            .chain(&self.contributes.opens)
            .chain(&self.contributes.archives)
            .chain(self.contributes.previews.keys())
        {
            if extension.starts_with('.') {
                return Err(ManifestError::Malformed(format!(
                    "file type {extension:?} should be an extension without a dot"
                )));
            }
        }

        // Every UI contribution has to be scoped to a property this plugin has
        // a relationship with.
        let scoped: Vec<&str> = self
            .contributes
            .properties
            .iter()
            .chain(&self.requires.properties)
            .map(String::as_str)
            .collect();

        let keyed: [(&'static str, Vec<&String>); 5] = [
            ("panel", self.contributes.panels.keys().collect()),
            ("action", self.contributes.actions.keys().collect()),
            ("viewer", self.contributes.viewers.keys().collect()),
            ("column", self.contributes.columns.keys().collect()),
            ("form", self.contributes.forms.keys().collect()),
        ];

        for (slot, properties) in keyed {
            for property in properties {
                if !scoped.contains(&property.as_str()) {
                    return Err(ManifestError::UnscopedContribution {
                        slot,
                        property: property.clone(),
                    });
                }
            }
        }

        // Module specifiers name a module, not a file. What extension it has
        // on disk belongs to whoever resolves it -- `.ts` in development,
        // `.js` after a build, a hashed name after bundling -- and a manifest
        // that spells one of those out has to be edited when the build
        // changes.
        if names_an_extension(&self.contributes.library_action_module) {
            return Err(ManifestError::ExtensionInSpecifier {
                slot: "library action",
                specifier: self.contributes.library_action_module.clone(),
            });
        }
        if names_an_extension(&self.contributes.action_module) {
            return Err(ManifestError::ExtensionInSpecifier {
                slot: "action",
                specifier: self.contributes.action_module.clone(),
            });
        }
        for host in &self.contributes.hosts {
            let bare = host.strip_prefix("*.").unwrap_or(host);
            if bare.is_empty() || bare.contains(['/', ':', ' ']) || !bare.contains('.') {
                return Err(ManifestError::Malformed(format!("{host:?} is not a host name")));
            }
        }

        for action in &self.contributes.automatic_actions {
            if !self.contributes.library_actions.contains(action) {
                return Err(ManifestError::Malformed(format!(
                    "{action:?} runs automatically but is not one of this plugin's library actions"
                )));
            }
        }

        // A bare field name: the sidebar and a list's column both ask for the
        // value an object shows under it, wherever that value came from. A
        // path would tie them to one namespace and one instance.
        let columns = self.contributes.columns.values().flatten();
        for field in self.contributes.facets.iter().chain(columns) {
            if field.is_empty() || field.contains(['/', '#', '@', ' ']) {
                return Err(ManifestError::Malformed(format!("{field:?} is not a field name")));
            }
        }

        for (vocabulary, kinds) in &self.contributes.links {
            if !self.contributes.vocabularies.contains(vocabulary) {
                return Err(ManifestError::Malformed(format!(
                    "links to {vocabulary:?}, which is not one of this plugin's vocabularies"
                )));
            }
            if kinds.is_empty() || kinds.iter().any(|kind| kind.is_empty() || kind.contains(' ')) {
                return Err(ManifestError::Malformed(format!("{vocabulary:?} names no usable link")));
            }
        }

        for view in self.contributes.view_icons.keys() {
            if !self.contributes.views.contains_key(view) {
                return Err(ManifestError::Malformed(format!(
                    "a picture for {view:?}, which is not one of this plugin's pages"
                )));
            }
        }

        self.check_settings()?;

        for (slot, modules) in [
            ("panel", &self.contributes.panels),
            ("viewer", &self.contributes.viewers),
            ("form", &self.contributes.forms),
            ("view", &self.contributes.views),
            ("preview", &self.contributes.previews),
        ] {
            for specifier in modules.values() {
                if names_an_extension(specifier) {
                    return Err(ManifestError::ExtensionInSpecifier {
                        slot,
                        specifier: specifier.clone(),
                    });
                }
            }
        }
        Ok(())
    }

    /// Each setting is stored under its key, so a key is one path segment and
    /// no two are the same; a choice between nothing cannot be drawn.
    fn check_settings(&self) -> Result<(), ManifestError> {
        let mut seen = std::collections::BTreeSet::new();
        for setting in &self.contributes.settings {
            let key = setting.key.as_str();
            if key.is_empty() || key.contains(['/', ' ']) {
                return Err(ManifestError::Malformed(format!("{key:?} is not a setting key")));
            }
            if !seen.insert(key) {
                return Err(ManifestError::Malformed(format!("setting {key:?} is declared twice")));
            }
            if setting.kind == SettingKind::Choice && setting.options.is_empty() {
                return Err(ManifestError::Malformed(format!("setting {key:?} offers no choices")));
            }
        }
        Ok(())
    }

    /// Properties this plugin is scoped to, whether it defines them or depends
    /// on them.
    pub fn scope(&self) -> impl Iterator<Item = &str> {
        self.contributes
            .properties
            .iter()
            .chain(&self.requires.properties)
            .map(String::as_str)
    }
}

#[cfg(test)]
mod tests {
    use super::*;


    fn with_panel(specifier: &str) -> Manifest {
        let mut manifest = Manifest { id: "test.plugin".into(), ..Default::default() };
        manifest.contributes.properties.push("thing".into());
        manifest.contributes.panels.insert("thing".into(), specifier.into());
        manifest
    }

    /// A manifest whose only contribution is one keyed slot, scoped to a
    /// property it does not declare.
    fn unscoped(slot: &str) -> Manifest {
        let mut manifest = Manifest { id: "test.plugin".into(), ..Default::default() };
        manifest.contributes.properties.push("mine".into());
        match slot {
            "panel" => manifest.contributes.panels.insert("theirs".into(), "./m".into()),
            "viewer" => manifest.contributes.viewers.insert("theirs".into(), "./m".into()),
            "form" => manifest.contributes.forms.insert("theirs".into(), "./m".into()),
            "action" => {
                manifest.contributes.actions.insert("theirs".into(), vec!["a".into()]);
                None
            }
            "column" => {
                manifest.contributes.columns.insert("theirs".into(), vec!["c".into()]);
                None
            }
            other => panic!("unknown slot {other}"),
        };
        manifest
    }

    #[test]
    fn every_keyed_slot_is_scope_checked() {
        // One list, five entries, and a sixth slot added later is checked only
        // if somebody remembers to extend it. Naming each slot here is what
        // turns forgetting into a failing test rather than a plugin placing a
        // form in a region it has no relationship to.
        for slot in ["panel", "action", "viewer", "column", "form"] {
            assert!(
                matches!(
                    unscoped(slot).check(),
                    Err(ManifestError::UnscopedContribution { .. })
                ),
                "a {slot} scoped to somebody else's property was allowed"
            );
        }
    }

    #[test]
    fn a_form_is_scoped_like_every_other_contribution() {
        // Requiring a property is the ticket, same as for a panel: a plugin
        // that will draw the second step of `paper` has to have a declared
        // relationship with `paper`.
        let mut manifest = Manifest { id: "test.plugin".into(), ..Default::default() };
        manifest.requires.properties.push("paper".into());
        manifest.contributes.forms.insert("paper".into(), "./newpaper".into());

        assert!(manifest.check().is_ok());
    }

    #[test]
    fn a_form_specifier_may_not_name_an_extension() {
        // Same rule as a panel's: which extension a module has on disk is the
        // resolver's business.
        let mut manifest = Manifest { id: "test.plugin".into(), ..Default::default() };
        manifest.contributes.properties.push("paper".into());
        manifest.contributes.forms.insert("paper".into(), "./newpaper.tsx".into());

        assert!(matches!(
            manifest.check(),
            Err(ManifestError::ExtensionInSpecifier { slot: "form", .. })
        ));
    }

    #[test]
    fn a_manifest_with_no_form_is_ordinary() {
        // Declaring a type without a form is legal; the core draws a plain one.
        let mut manifest = Manifest { id: "test.plugin".into(), ..Default::default() };
        manifest.contributes.properties.push("paper".into());

        assert!(manifest.check().is_ok());
        assert!(manifest.contributes.forms.is_empty());
    }

    #[test]
    fn a_specifier_without_an_extension_is_fine() {
        assert!(with_panel("./panel").check().is_ok());
        assert!(with_panel("./panels/Booth").check().is_ok());
        assert!(with_panel("../shared/Panel").check().is_ok());
    }

    #[test]
    fn a_specifier_naming_a_build_output_is_refused() {
        for bad in ["./panel.js", "./panel.ts", "./dist/panel.mjs", "panel.tsx"] {
            assert!(
                matches!(
                    with_panel(bad).check(),
                    Err(ManifestError::ExtensionInSpecifier { .. })
                ),
                "{bad} was accepted"
            );
        }
    }

    #[test]
    fn a_dot_that_is_not_an_extension_is_left_alone() {
        // A version fragment in a directory or a name is part of the name.
        // Refusing these would make the rule about dots rather than about
        // build outputs.
        assert!(with_panel("./panels/v1.2/Booth").check().is_ok());
        assert!(with_panel("./Panel.v2").check().is_ok());
    }

    #[test]
    fn a_viewer_is_held_to_the_same_rule() {
        let mut manifest = Manifest { id: "test.plugin".into(), ..Default::default() };
        manifest.contributes.properties.push("thing".into());
        manifest.contributes.viewers.insert("thing".into(), "./viewer.js".into());

        assert!(matches!(
            manifest.check(),
            Err(ManifestError::ExtensionInSpecifier { slot: "viewer", .. })
        ));
    }

    #[test]
    fn a_facet_is_a_bare_field_name() {
        // A path would pin the facet to one namespace and one instance, and
        // the sidebar asks for the value an object shows, wherever it came
        // from.
        let mut manifest = Manifest { id: "test.plugin".into(), ..Default::default() };
        manifest.contributes.facets = vec!["category".into()];
        assert!(manifest.check().is_ok());

        for bad in ["", "vrchat#1/category", "@pin/category", "two words"] {
            manifest.contributes.facets = vec![bad.into()];
            assert!(
                matches!(manifest.check(), Err(ManifestError::Malformed(_))),
                "{bad:?} was accepted"
            );
        }
    }

    #[test]
    fn an_automatic_action_has_to_be_a_library_action() {
        let mut manifest = Manifest { id: "test.plugin".into(), ..Default::default() };
        manifest.contributes.library_actions = vec!["fetch".into()];
        manifest.contributes.library_action_module = "./action".into();
        manifest.contributes.automatic_actions = vec!["fetch".into()];
        assert!(manifest.check().is_ok());

        manifest.contributes.automatic_actions = vec!["delete everything".into()];
        assert!(matches!(manifest.check(), Err(ManifestError::Malformed(_))));
    }

    #[test]
    fn a_plugin_from_the_future_says_so() {
        let error = Manifest::parse(r#"{"id":"a.b","api":99}"#).expect_err("accepted");
        assert_eq!(error, ManifestError::NewerApi(99));
        assert!(error.to_string().contains("99"));
    }

    #[test]
    fn a_manifest_that_says_little_reads_as_built_in_and_first_contract() {
        let manifest = Manifest::parse(r#"{"id":"a.b"}"#).expect("parse");
        assert_eq!((manifest.api, manifest.origin), (1, Origin::BuiltIn));
    }

    #[test]
    fn links_go_to_a_vocabulary_the_plugin_declares() {
        let with = |links: &str| {
            Manifest::parse(&format!(
                r#"{{"id":"a.b","contributes":{{"vocabularies":["avatar"],"links":{links}}}}}"#
            ))
        };
        assert!(with(r#"{"avatar":["supports","owned"]}"#).is_ok());
        assert!(with(r#"{"other":["supports"]}"#).is_err());
        assert!(with(r#"{"avatar":[]}"#).is_err());
        assert!(with(r#"{"avatar":["is a"]}"#).is_err());
    }

    #[test]
    fn settings_have_distinct_keys_and_choices_have_options() {
        let with = |settings: &str| {
            Manifest::parse(&format!(r#"{{"id":"a.b","contributes":{{"settings":[{settings}]}}}}"#))
        };
        assert!(with(r#"{"key":"depth","label":"Depth","kind":"number","default":"1"}"#).is_ok());
        assert!(with(r#"{"key":"how","label":"How","kind":"choice","options":["a","b"]}"#).is_ok());
        for bad in [
            r#"{"key":"","label":"x"}"#,
            r#"{"key":"a/b","label":"x"}"#,
            r#"{"key":"a","label":"x"},{"key":"a","label":"y"}"#,
            r#"{"key":"a","label":"x","kind":"choice"}"#,
        ] {
            assert!(with(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_view_names_a_module_and_an_opened_type_names_an_extension() {
        let of = |body: &str| Manifest::parse(&format!(r#"{{"id":"a.b","contributes":{{{body}}}}}"#));
        assert!(of(r#""views":{"wardrobe":"./wardrobe"},"opens":["blend"]"#).is_ok());
        assert!(of(r#""views":{"wardrobe":"./wardrobe.js"}"#).is_err());
        assert!(of(r#""views":{"wardrobe":"./wardrobe"},"view_icons":{"wardrobe":"person"}"#).is_ok());
        assert!(of(r#""view_icons":{"wardrobe":"person"}"#).is_err());
        assert!(of(r#""opens":[".blend"]"#).is_err());
        assert!(of(r#""archives":["zip"]"#).is_ok());
        assert!(of(r#""archives":[".zip"]"#).is_err());
    }
}
