/**
 * The shape of what a plugin declares.
 *
 * These types describe the JSON the core produces, and nothing more. The
 * checking lives in Rust — `plugin::manifest` refuses a bad id, a reserved
 * property and a contribution scoped to a property the plugin has no
 * relationship with, and `plugin::registry` refuses duplicates, unsatisfied
 * requirements and cycles. A manifest that reaches this side has already been
 * through all of it.
 *
 * Repeating those checks here would put one rule in two languages, and two
 * copies of a rule drift. The day they disagree, the disagreement is silent:
 * one side loads a plugin the other rejected, and the symptom shows up
 * somewhere else entirely. So the host validates nothing and describes
 * everything.
 */

/** A plugin's declaration, as the core hands it over. */
export interface Manifest {
  /** `yukifile.vrc`, `com.example.epub`. Unique among loaded plugins. */
  readonly id: string;

  /**
   * The directory it was read from, relative to `plugins/`.
   *
   * Filled in by discovery, not declared. A manifest's `./panel` is relative
   * to this, not to whatever file is doing the importing — resolving it
   * against the importer is a 404 for a file that exists.
   */
  readonly directory?: string;

  /** Whether it is compiled in or was installed by the person. */
  readonly origin?: "built_in" | "installed";
  /** What a person calls it. The id stands in when it is missing. */
  readonly name?: string;
  readonly version?: string;
  readonly description?: string;
  /**
   * What its words read as in other languages: language, then the word as the
   * manifest or the plugin's code spells it.
   */
  readonly labels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly contributes?: Contributes;
  readonly requires?: Requires;
}

/** What a plugin adds. */
export interface Contributes {
  /** Semantic properties this plugin defines: `vrchat`, `booth`. */
  readonly properties?: readonly string[];

  /**
   * Fields that contribute to a shared concept rather than staying this
   * plugin's own. Empty means isolation.
   */
  readonly shared?: readonly string[];

  /** Controlled name lists: `avatar`, `author`. */
  readonly vocabularies?: readonly string[];

  /**
   * Vocabulary to the kinds of link an object may have to its terms, the
   * usual one first: `avatar` to `supports` and `owned`.
   */
  readonly links?: Readonly<Record<string, readonly string[]>>;

  /** Extension to the factual properties it brings, without the dot. */
  readonly file_types?: Readonly<Record<string, readonly string[]>>;

  /** Property to the panel module rendered in its region. */
  readonly panels?: Readonly<Record<string, string>>;

  /** Property to the actions offered on objects carrying it. */
  readonly actions?: Readonly<Record<string, readonly string[]>>;

  /**
   * The module holding this plugin's object actions.
   *
   * One module for all of them, as with library actions. Its
   * `runObjectAction` is handed a `PressedApi`: the ordinary api plus the
   * network, lent for the duration of the press and only for `hosts`.
   */
  readonly action_module?: string;

  /** Hosts this plugin's actions may reach: `booth.pm`, `*.booth.pm`. */
  readonly hosts?: readonly string[];

  /**
   * Fields worth filtering the library by: `category`, `vendor`. The sidebar
   * lists each one's values with a count.
   */
  readonly facets?: readonly string[];

  /** Property to the full-screen viewer module. */
  readonly viewers?: Readonly<Record<string, string>>;

  /**
   * Extension to the module that draws one file of that kind, on its own.
   *
   * A viewer belongs to an object and is keyed by what the object is. This is
   * asked about a file, which may be no object at all, or be inside an
   * archive.
   */
  readonly previews?: Readonly<Record<string, string>>;

  /** Pages of the plugin's own, by title, listed in the sidebar. */
  readonly views?: Readonly<Record<string, string>>;

  /** The picture beside a page's name, by its title: one of those in `places.ts`. */
  readonly view_icons?: Readonly<Record<string, string>>;

  /** What a person may decide about the plugin, drawn on the settings page. */
  readonly settings?: readonly Setting[];

  /**
   * Extensions of files this plugin may open with the system's own program,
   * inside a press. The counterpart of `hosts` for the disk.
   */
  readonly opens?: readonly string[];

  /**
   * Extensions of files that are archives. The application offers to unpack
   * them, and looks for the ones that already lie unpacked.
   */
  readonly archives?: readonly string[];

  /** Property to the fields worth a column in the list. */
  readonly columns?: Readonly<Record<string, readonly string[]>>;

  /**
   * Property to the module asking for what it needs when an object is made.
   *
   * The only slot that draws before its object exists. Every other one is
   * visible because the object carries the property; here the person has just
   * said it will, and nothing has been written yet.
   */
  readonly forms?: Readonly<Record<string, string>>;

  /**
   * Actions that belong to the library rather than to any object.
   *
   * Scanning, importing and exporting act on the library as a whole. A fresh
   * library has no objects, so an action keyed to a property would be
   * unreachable exactly when it is most needed.
   */
  readonly library_actions?: readonly string[];

  /**
   * The module holding this plugin's library actions.
   *
   * One module for all of them: a scan and an export of the same library are
   * two entry points into one body of knowledge.
   */
  readonly library_action_module?: string;

  /**
   * Library actions that may run without a press, once a person switches
   * them on in the library's settings. Each is also in `library_actions`.
   */
  readonly automatic_actions?: readonly string[];
}

/** One thing about a plugin a person decides. Stored at {@link settingKey}. */
export interface Setting {
  readonly key: string;
  readonly label: string;
  /**
   * `folder` is one on this computer, chosen in the system's own dialog. The
   * plugin cannot read what is in it; a command may look there for it.
   */
  readonly kind: "text" | "number" | "toggle" | "choice" | "folder";
  /** What the plugin assumes when nothing is stored. */
  readonly default?: string;
  readonly help?: string;
  /** The choices, when `kind` is `choice`. */
  readonly options?: readonly string[];
}

/** Where the library keeps a plugin's setting. */
export function settingKey(plugin: string, key: string): string {
  return `${plugin}/${key}`;
}

/**
 * What a plugin needs from whoever provides it.
 *
 * Properties only. There is deliberately no field for a plugin id, matching
 * the Rust side: naming one would tie a plugin to an implementation rather
 * than to the contract it depends on.
 */
export interface Requires {
  readonly properties?: readonly string[];
}

/**
 * A property instance as it appears on an object: `booth`, `booth#1`.
 *
 * Contributions are keyed by the bare name; an object carries instances. The
 * two are matched by {@link bareName}.
 */
export type PropertyInstance = string;

/**
 * The property name an instance belongs to.
 *
 * `booth#1` and `booth#2` are two Booth pages on one object, and a plugin
 * contributing to `booth` speaks for both. Splitting on the instance counter
 * is what lets one manifest entry cover an object that carries the same
 * property twice.
 */
export function bareName(instance: PropertyInstance): string {
  const hash = instance.indexOf("#");
  return hash === -1 ? instance : instance.slice(0, hash);
}
