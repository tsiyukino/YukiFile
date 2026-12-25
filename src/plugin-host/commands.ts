/**
 * How a plugin asks the core to do something.
 *
 * The Rust side holds one array of allowed commands and one bridge function
 * per row. This is the calling end: a plugin receives an {@link Api} and calls
 * methods on it, rather than assembling command names itself.
 *
 * # Invocation is injected
 *
 * {@link apiFor} takes an {@link Invoke} rather than importing Tauri. Same
 * reason the loader takes a resolver: a panel that imports `@tauri-apps/api`
 * can only be tested inside Tauri, and a plugin whose failure paths are never
 * exercised fails in front of the user instead.
 *
 * # Names are derived, not written down again
 *
 * `archive.list` becomes `archiveList` by rule. Rust derives `archive_list`
 * from the same string by its own rule. Neither side holds a table mapping one
 * spelling to another, so there is no third place to keep in step — a command
 * renamed on the list is renamed everywhere or fails to resolve, rather than
 * quietly calling something that no longer exists.
 */

import type { Manifest } from "./types.js";

/** How a command name and its arguments reach the core. */
export type Invoke = (
  command: string,
  args: Record<string, unknown>,
) => Promise<unknown>;

/** One entry inside an archive. */
export interface ArchiveMember {
  readonly path: string;
  readonly size: number;
  readonly compressed_size: number;
  readonly is_dir: boolean;
  /** The stored name escapes the archive root. Nothing is extracted, so this
   * cannot overwrite anything; it is reported because the name reaches a
   * screen. */
  readonly escapes_root: boolean;
}

/** The picture Unity kept of one asset, and where to fetch it. */
export interface UnityPicture {
  readonly guid: string;
  readonly url: string;
}

/** One asset inside a Unity package. */
export interface UnityAsset {
  readonly guid: string;
  /** The path inside the Unity project, with `/` separators. */
  readonly path: string;
  /** Absent for a folder asset. */
  readonly size: number | null;
  readonly has_preview: boolean;
}

/** One stored value on an object. */
export interface StoredValue {
  readonly path: string;
  readonly value: string;
}

/**
 * One object, as a plugin reads it.
 *
 * The id is a string. Object ids are 62 bits — time in the high bits,
 * randomness in the low — and a JavaScript number holds 53, so
 * `3750587936530965241` would arrive as `3750587936530965000` and every
 * lookup with it would fail. Keeping them as text is what makes them
 * survive the crossing.
 */
export interface ObjectRecord {
  readonly id: ObjectId;
  readonly values: readonly StoredValue[];
}

/** One source for a shared field, with where it came from. */
export interface Source {
  readonly value: string;
  /** `null` for a bare field entered directly, else the property instance. */
  readonly from: string | null;
}

/** One plugin's region: its property instance and the fields it owns. */
export interface Region {
  readonly property: string;
  readonly instance: number;
  readonly fields: Readonly<Record<string, string>>;
}

/** A value resolution could not place, worth surfacing. */
export interface Skipped {
  readonly path: string;
  readonly reason: string;
}

/**
 * One object resolved into what to show.
 *
 * Shared and private fields arrive apart, because the page renders them
 * differently: a shared field is one row with its sources listed, a private
 * field belongs inside its plugin's region.
 */
export interface FlatObject {
  readonly id: ObjectId;
  readonly shared: Readonly<Record<string, readonly Source[]>>;
  readonly regions: readonly Region[];
  readonly skipped: readonly Skipped[];
  /**
   * Every property instance the object carries, filled in or not.
   *
   * Panel visibility keys off this rather than off `regions`: a `.zip` is an
   * archive before any plugin writes a thing about it, so keying on regions
   * would show a plugin's panel only after that plugin had already written
   * something.
   */
  readonly carries: readonly string[];
  /** Field name to the source it is pinned to: `cover` → `gumroad#1`. */
  readonly pins?: Readonly<Record<string, string>>;
  /** Where it sits on disk. Empty for a grouping. */
  readonly locations: readonly Location[];
}

/** One place an object sits. */
export interface Location {
  /** Relative to the library root, with `/` separators on every platform. */
  readonly path: string;
  readonly kind: "file" | "folder";
  /** Size in bytes. Absent for a folder. */
  readonly size: number | null;
}

/**
 * An object id.
 *
 * A string, not a number: see {@link ObjectRecord}.
 */
export type ObjectId = string;

/** A page of object ids, and how many there are in total. */
export interface ObjectIds {
  readonly ids: readonly ObjectId[];
  /** Every object in the library, so a caller knows whether it has them all. */
  readonly total: number;
}

/**
 * One mounted property instance.
 *
 * No `shared` list: which fields are shared comes from the manifests, which
 * `pluginList` already returned. Sending it twice would give the frontend two
 * answers to keep in step.
 */
export interface MountRow {
  readonly namespace: string;
  readonly instance: number;
}

/**
 * One row in a list.
 *
 * A name and a path, and nothing else. Resolving each object fully would read
 * every value and every mount for a row showing one line of text.
 */
export interface Summary {
  readonly id: ObjectId;
  /** The title, the filename, or nothing for an unnamed grouping. */
  readonly name: string | null;
  /** Its first location. Absent for a grouping. */
  readonly path: string | null;
  readonly kind: "file" | "folder" | null;
  /** A stored cover's path, when one is recorded. What a card draws. */
  readonly cover?: string | null;
  /** How many objects this one contains. */
  readonly children?: number;
  /** The fields asked for, as the object shows them. */
  readonly facets?: Readonly<Record<string, string>>;
  /** Terms in the vocabularies asked for that it points at, by label. */
  readonly terms?: readonly { readonly vocab: string; readonly id: string; readonly label: string }[];
  /** For a grouping with no cover of its own, up to four covers from inside it. */
  readonly previews?: readonly string[];
}

/**
 * What to narrow the library to. Every part is optional.
 *
 * Within one group the choices are alternatives (two categories show things
 * in either); across groups they all apply (a category and an avatar show
 * things that are both). A field value of `null` matches objects showing
 * nothing under that field.
 */
export interface Filter {
  readonly text?: string;
  readonly properties?: readonly string[];
  readonly fields?: readonly { readonly field: string; readonly value: string | null }[];
  readonly terms?: readonly { readonly vocab: string; readonly term: string }[];
  /** Only what this object contains, one level down. */
  readonly within?: ObjectId | null;
  /** Only what nothing contains: the top of the tree a plugin built. */
  readonly top?: boolean;
}

/** How matches are ordered: by name, newest first, or oldest first. */
export type Sort = "name" | "newest" | "oldest";

/** A page of matches and how many match in all. */
export interface QueryPage {
  readonly ids: ObjectId[];
  readonly total: number;
}

/**
 * What there is to choose in each sidebar group, counted against a filter.
 *
 * A group's counts set its own choices aside, so they say what choosing
 * another value there would add.
 */
export interface Facets {
  readonly total: number;
  readonly properties: readonly { readonly property: string; readonly count: number }[];
  readonly fields: readonly {
    readonly field: string;
    /** Most common first; `null`, the objects showing nothing, last. */
    readonly values: readonly { readonly value: string | null; readonly count: number }[];
  }[];
  readonly vocabularies: readonly {
    readonly vocab: string;
    /** Only terms something points at, most pointed at first. */
    readonly terms: readonly { readonly id: string; readonly label: string; readonly count: number }[];
  }[];
}

/** One entry on disk. */
export interface Entry {
  /** Relative to the walk root, with `/` separators on every platform. */
  readonly path: string;
  readonly kind: "file" | "folder";
  /** Size in bytes. Absent for a folder. */
  readonly size: number | null;
  /** Seconds since the Unix epoch, when the filesystem reports one. */
  readonly mtime: number | null;
}

/**
 * One path the library holds an object at.
 *
 * What a disk browser lines a listing up against: the path says a row is
 * already recorded, and the object is what to open instead of offering to add
 * it a second time.
 */
export interface KnownPath {
  /** Relative to the library root, with `/` separators. */
  readonly path: string;
  readonly object: ObjectId;
}

/**
 * One set awaiting review, with enough to list it.
 *
 * Set and entry ids are row ids, small enough to cross as numbers. Object ids
 * are not, which is why {@link ChangeEntry.object} is a string like every other
 * object id.
 */
export interface ChangeSetSummary {
  readonly id: number;
  /** Where it came from, for the person reading the list. */
  readonly label: string;
  /** Milliseconds since the Unix epoch. */
  readonly created: number;
  readonly additions: number;
  readonly modifications: number;
  /** How many entries are currently accepted, of either kind. */
  readonly accepted: number;
}

/** One proposed write. */
export interface ChangeEntry {
  readonly id: number;
  readonly object: ObjectId;
  /** The stored path: `title`, `booth#1/price`. */
  readonly field: string;
  /** What the field held when the set was built. `null` for an addition. */
  readonly old: string | null;
  /** What is proposed. `null` proposes clearing the field. */
  readonly new: string | null;
  readonly reason: string | null;
  readonly accepted: boolean;
  readonly kind: "addition" | "modification";
}

/**
 * Where a cover's bytes come from.
 *
 * A file in the library, an image inside a zip, or the preview of one asset
 * in a package (on disk, or inside a zip via `member`). The core reads the
 * bytes; a plugin never does.
 */
export type CoverSource =
  | { readonly from: "file"; readonly path: string }
  | { readonly from: "member"; readonly path: string; readonly member: string }
  | { readonly from: "preview"; readonly path: string; readonly member?: string; readonly guid: string };

/** One setting the library holds. */
export interface SettingRow {
  readonly key: string;
  readonly value: string;
}

/** One installed plugin, and whether this library runs it. */
export interface PluginRow {
  readonly id: string;
  readonly directory: string;
  /** Empty when the manifest does not say; the id then stands for it. */
  readonly name?: string;
  readonly version?: string;
  readonly description?: string;
  readonly origin?: "built_in" | "installed";
  /** Named in the library's list, or the list is absent and everything runs. */
  readonly enabled: boolean;
  /** Loaded in this session. Differs from `enabled` until the next open. */
  readonly running: boolean;
}

/** A library the picker offers. */
export interface RecentLibrary {
  readonly path: string;
  /** The folder's own name. */
  readonly name: string;
  /** Whether the folder is there now. A drive not plugged in is not. */
  readonly exists: boolean;
  /** Whether it is the one open. */
  readonly current: boolean;
}

/** The library, as a settings page describes it. */
export interface LibraryInfo {
  readonly root: string;
  readonly plugins: readonly PluginRow[];
  /** Whether the library has chosen; `false` means everything installed runs. */
  readonly chosen: boolean;
  readonly skipped: readonly (readonly [string, string])[];
}

/** What one request returned. */
export interface Fetched {
  readonly status: number;
  /** The body as text. A picture goes through `coverFetch` instead. */
  readonly body: string;
}

/** What an export wrote. */
export interface Exported {
  readonly objects: number;
  readonly terms: number;
  /** Edges to objects with no path, which the contract cannot name. */
  readonly edges_left_out: number;
}

/** One possible move a rescan could not prove. */
export interface Candidate {
  readonly object: ObjectId;
  readonly from: string;
  readonly to: string;
  readonly kind: "file" | "folder";
}

/** What a rescan found and did. */
export interface Rescanned {
  readonly moved: number;
  readonly touched: number;
  readonly removed: number;
  /** Paths on disk nothing claims. A plugin's scan decides about them. */
  readonly added: readonly string[];
  readonly candidates: readonly Candidate[];
  readonly unreadable: readonly string[];
}

/** What applying a set did. */
export interface Applied {
  readonly changed: number;
  readonly already_matched: number;
  readonly declined: number;
}

/**
 * What an edge points at.
 *
 * Tagged the way the bridge sends it, and the same shape `objectEdgeAdd`
 * takes back, so a panel that read an edge can hand it over unchanged.
 */
export type EdgeTarget =
  | { readonly target: "object"; readonly id: ObjectId }
  | { readonly target: "term"; readonly vocab: string; readonly term: string };

/** What a change to many objects did. */
export interface Bulk {
  /** Objects it made a difference to. */
  readonly changed: number;
  /** Objects that already were as asked. */
  readonly unchanged: number;
}

/** One edge leaving an object: `supports → avatar:manuka`. */
export type Edge = { readonly kind: string } & EdgeTarget;

/** What setting a value did. */
export type Written = "added" | "replaced" | "cleared" | "unchanged";

/** One object pointing at a term, and how. */
export interface Pointer {
  readonly object: ObjectId;
  /** `supports`, `owned`, whatever the edge said. */
  readonly kind: string;
}

/** One vocabulary term. */
export interface Term {
  readonly vocab: string;
  readonly id: string;
  readonly label: string;
}

/** One term with everything a person managing the list needs. */
export interface TermDetail {
  readonly id: string;
  readonly label: string;
  /** Every spelling that resolves to it, its label and id included. */
  readonly aliases: readonly string[];
  /** How many objects point at it. */
  readonly uses: number;
}

/** What recycling did. */
export interface Recycled {
  readonly recycled: number;
  /** Objects forgotten because nothing of them was left. */
  readonly forgotten: number;
}

/** Files with the same content, by size. */
export interface DuplicateGroup {
  readonly size: number;
  readonly paths: readonly string[];
}

/** Every set of identical files in the library. */
export interface Duplicates {
  readonly groups: readonly DuplicateGroup[];
  /** Bytes that keeping one of each would free. */
  readonly wasted: number;
  readonly unreadable: readonly string[];
}

/** One history entry. */
export interface HistoryEntry {
  readonly field: string;
  readonly old: string | null;
  readonly new: string | null;
  /** Milliseconds since the Unix epoch. */
  readonly at: number;
}

/** What an import did. */
export interface Proposal {
  readonly written: number;
  readonly unchanged: number;
  readonly objects_created: number;
  readonly terms: number;
  readonly edges: number;
  /** The change set holding what needs a person, or null if nothing does. */
  readonly pending: number | null;
}

/**
 * Why a command failed.
 *
 * Mirrors `bridge::error::BridgeError`, which is serialised with the variant
 * in `kind`. A plugin switching on `kind` gets a decision it can act on —
 * "the file is not an archive" — rather than a message it has to match against.
 */
export interface CommandError {
  readonly kind: string;
  readonly detail?: string;
}

/** Everything a plugin may ask for. */
export interface Api {
  objectGet(id: ObjectId): Promise<ObjectRecord>;
  objectList(ids: readonly ObjectId[]): Promise<ObjectRecord[]>;
  objectFlat(id: ObjectId): Promise<FlatObject>;
  /**
   * A page of object ids, from the top of the tree or inside one object.
   *
   * `within` names an object and returns what it contains; without it the
   * page is the top level, meaning objects nothing contains. A library of
   * 1518 files is a handful of top folders and everything under them.
   */
  objectIds(
    after: ObjectId | null,
    limit: number,
    within?: ObjectId | null,
  ): Promise<ObjectIds>;
  /**
   * One row per object: a name, a path, a cover. With `fields` and
   * `vocabularies`, also what each shows under those fields and the terms in
   * those vocabularies it points at -- what a card says under its name.
   */
  objectSummaries(
    ids: readonly ObjectId[],
    fields?: readonly string[],
    vocabularies?: readonly string[],
  ): Promise<Summary[]>;
  /**
   * A page of the objects a filter matches, across the whole library rather
   * than one level of it, and how many match in all.
   */
  objectQuery(filter: Filter, sort: Sort, offset: number, limit: number): Promise<QueryPage>;
  /** Counts for the sidebar: properties, the fields named, the vocabularies named. */
  objectFacets(filter: Filter, fields: readonly string[], vocabularies: readonly string[]): Promise<Facets>;
  pluginList(): Promise<Manifest[]>;
  mountOrder(): Promise<MountRow[]>;
  objectEdges(id: ObjectId): Promise<Edge[]>;
  termResolve(vocab: string, surface: string): Promise<string | null>;
  termList(vocab: string): Promise<Term[]>;
  /** The same terms with their other spellings and how much points at each. */
  termDetails(vocab: string): Promise<TermDetail[]>;
  /**
   * One of the library's settings, or `null`.
   *
   * A plugin reads its own keys: `vrchat.grouping_depth`. The core keeps the
   * string and reads none of them.
   */
  settingGet(key: string): Promise<string | null>;
  /** Every vocabulary the library holds a term in. From the terms, not the manifests. */
  termVocabularies(): Promise<string[]>;
  /**
   * Every object pointing at a term, with the kind of each edge.
   *
   * The reverse lookup: what fits Manuka, answered from what is owned. An
   * object with two kinds of edge to the term appears twice.
   */
  termObjects(vocab: string, term: string): Promise<Pointer[]>;
  archiveList(path: string): Promise<ArchiveMember[]>;
  /**
   * What a Unity package holds, without unpacking it.
   *
   * `member` names an entry of the zip at `path`, as `archiveList` spelled
   * it; without it `path` is the package. A plugin never holds the bytes, so
   * reading inside one is the core's to do.
   */
  unitypackageList(path: string, member?: string | null): Promise<UnityAsset[]>;
  /**
   * The Unity projects on this computer: those Unity Hub lists, and those in
   * the folder a setting names. `setting` is the whole key of one a manifest
   * declares with kind `folder`.
   */
  unityProjects(setting?: string | null): Promise<UnityProject[]>;
  /**
   * How much of each package a project has, by the GUIDs both carry. `null`
   * for a package that cannot be read; `null` altogether when only what is
   * `known` was asked for and nobody has looked at the project yet.
   */
  unityImported(project: string, packages: readonly PackageAt[], look: Look): Promise<(Imported | null)[] | null>;
  /**
   * What is on disk, as facts.
   *
   * Paths come back relative to `under`: walking `Clothing` reports
   * `outfit.zip`, not `Clothing/outfit.zip`.
   *
   * `depth` stops the walk rather than filtering its result — one directory in
   * a large library holds 281 entries, and rendering ten should not read the
   * other 271. Omitting it reads the whole tree, which is what a scanning
   * plugin needs and a browser does not.
   */
  fsWalk(under: string | null, depth?: number | null): Promise<Entry[]>;
  /**
   * Every path the library holds an object at, sorted.
   *
   * The whole library rather than one directory: a browser steps through
   * directories faster than it changes the library, so one read held for the
   * session costs less than a query per step. Refetch when the library
   * changes, not when the directory does.
   */
  pathList(): Promise<KnownPath[]>;
  /**
   * A URL a viewer can render, for one file.
   *
   * Not the bytes. The data goes from disk into a `<canvas>` or `<img>`
   * without passing through plugin JavaScript, so a plugin that can render a
   * file still cannot read it — which matters because a plugin that can read
   * and can also call `importPropose` can encode what it read into what it
   * proposes.
   */
  fileUrl(path: string): Promise<string>;
  /**
   * The same for one member of an archive, copied out to be looked at. Its
   * name is as `archiveList` spelled it.
   */
  archiveMemberUrl(path: string, member: string): Promise<string>;
  /**
   * The pictures a Unity package holds of its own assets, the first few
   * hundred. `member` as for `unitypackageList`.
   */
  unitypackagePreviews(path: string, member?: string | null): Promise<UnityPicture[]>;
  hashOf(path: string): Promise<string>;
  historyOf(id: ObjectId): Promise<HistoryEntry[]>;
  importPropose(label: string, document: string): Promise<Proposal>;
  /**
   * Every set awaiting review, oldest first.
   *
   * Readable by a plugin so a panel can say that a proposal is waiting on
   * what it draws. Deciding one is the application's alone.
   */
  changesPending(): Promise<ChangeSetSummary[]>;
  /** What one set proposes, in a stable order. */
  changesEntries(set: number): Promise<ChangeEntry[]>;
}

/**
 * The Tauri handler name for a listed command.
 *
 * `archive.list` is invoked as `archive_list`, matching
 * `bridge::handler_name`. Both are a `replace` on the same string rather than
 * a lookup, so the two cannot disagree about a name neither of them stores.
 */
export function handlerName(listed: string): string {
  return listed.replaceAll(".", "_");
}

/**
 * The method name for a listed command.
 *
 * `archive.list` is `archiveList`. The rule is the same shape as
 * {@link handlerName} — derived from the command name, not written down beside
 * it.
 */
export function methodName(listed: string): string {
  const [head, ...rest] = listed.split(".");
  return (
    (head ?? "") +
    rest.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")
  );
}

/** One place an object sits, as the person adding it names it. */
export interface PathAt {
  readonly path: string;
  readonly kind: "file" | "folder";
}

/**
 * What a new object is made of.
 *
 * `properties` is a list because an object is what its properties say it is,
 * plural: a PDF can be a paper and a VRChat asset at once. `paths` may be empty,
 * which makes a grouping.
 *
 * `values` is nested by property so the core writes `paper#1/doi` itself. A flat
 * map would put that spelling here, and a form returning a bare `doi` would land
 * in the shared field space — which is what property namespaces prevent.
 * `shared` is for fields belonging to no property, like `title`.
 */
export interface NewObject {
  readonly paths?: readonly PathAt[];
  readonly properties?: readonly string[];
  readonly values?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly shared?: Readonly<Record<string, string>>;
}

/** A Unity project on this computer. Where it is, is not said. */
export interface UnityProject {
  /** What to ask about it by. */
  readonly key: string;
  readonly name: string;
  /** The editor it was last opened with: `2022.3.22f1`. */
  readonly version: string | null;
  /** When it was last worked in, in milliseconds since the Unix epoch. */
  readonly at: number | null;
}

/** A package to ask about: a file, or a member of an archive. */
export interface PackageAt {
  readonly path: string;
  readonly member?: string | null | undefined;
}

/** How many of a package's files a project has. */
export interface Imported {
  readonly present: number;
  readonly total: number;
}

/**
 * How hard to look at a project: say what is `known` from last time, read it
 * if it `changed` since, or read it `again` whatever it says.
 */
export type Look = "known" | "changed" | "again";

/** Something in the folder downloads land in. */
export interface Download {
  readonly name: string;
  /** Absolute, as `fileBring` wants it. */
  readonly path: string;
  readonly kind: "file" | "folder";
  readonly size: number | null;
  /** Milliseconds since the Unix epoch. */
  readonly at: number | null;
}

export interface Inbox {
  /** `null` when the system has no such folder and nobody named one. */
  readonly folder: string | null;
  /** False when it could not be read. */
  readonly there: boolean;
  /** Newest first. */
  readonly items: readonly Download[];
}

/** A copy of the library's database. */
export interface Backup {
  readonly name: string;
  /** Milliseconds since the Unix epoch. */
  readonly at: number;
  readonly why: "daily" | "update" | "restore" | "asked";
  readonly size: number;
  /** How many things it knows of, or `null` when it cannot be read. */
  readonly objects: number | null;
}

/** One thing somebody did to the library, as the journal kept it. */
export interface Deed {
  readonly id: number;
  /** Milliseconds since the Unix epoch. */
  readonly at: number;
  /** The command that did it: `file.move`. */
  readonly kind: string;
  /** What the command said about itself: a name, a count. */
  readonly detail: Readonly<Record<string, unknown>>;
  /** When it was undone, if it is. */
  readonly undone: number | null;
  /** False when it changed too much to be kept. */
  readonly reversible: boolean;
}

/** What unpacking did. */
export interface Unpacked {
  /** The folders that came out. */
  readonly folders: readonly string[];
  /** What could not be unpacked, with the refusal the bridge gave for it. */
  readonly failed: readonly (readonly [path: string, why: unknown])[];
}

/** An archive with everything in it already unpacked beside it. */
export interface SpareArchive {
  readonly archive: string;
  readonly folder: string;
  readonly size: number;
  /** The objects at each, when the library knows them. */
  readonly archive_object: ObjectId | null;
  readonly folder_object: ObjectId | null;
}

/** One thing and the path it is to have. */
export interface Relocation {
  readonly from: string;
  readonly to: string;
}

/** What arranging did. */
export interface Arranged {
  /** Where each thing is now, in the order asked for. */
  readonly paths: readonly string[];
  readonly moved: number;
  /** Folders left empty and taken away. */
  readonly cleared: number;
}

/**
 * What only the application may ask for.
 *
 * The writing a person does. A plugin proposing objects goes through
 * `importPropose`, where what it proposes is reviewed; handing it a direct write
 * would route around the review that exists for that reason. `plugin::commands`
 * draws the same line with a second list rather than more rows in the first.
 */
export interface AppApi {
  /** Make an object. Returns its id. */
  objectCreate(object: NewObject): Promise<ObjectId>;
  /** Remove an object and everything hung on it. Files on disk are untouched. */
  objectForget(id: ObjectId): Promise<void>;
  /**
   * Write one field on an existing object, whatever it held.
   *
   * The person is the review, so this overwrites where an import would have
   * proposed, and records the change in history as theirs. An empty value
   * clears. A bare path (`title`) outranks every source; a namespaced one
   * (`paper#1/doi`) lands in that property's region.
   */
  objectValueSet(id: ObjectId, field: string, value: string): Promise<Written>;
  /** Say an object is something, after it was made. */
  objectPropertyAdd(id: ObjectId, property: string): Promise<void>;
  /** Unsay it. Values under the property stay, and read back if it returns. */
  objectPropertyRemove(id: ObjectId, property: string): Promise<void>;
  /** Point an object at a term or another object. The target has to exist. */
  objectEdgeAdd(id: ObjectId, kind: string, target: EdgeTarget): Promise<void>;
  /**
   * Set one field on many objects in one transaction. A field a plugin keeps
   * to itself is written where its plugin keeps it; a shared one bare. An
   * empty value clears it.
   */
  objectsFieldSet(ids: readonly ObjectId[], field: string, value: string): Promise<Bulk>;
  /** Point many objects at one target, in one transaction. */
  objectsEdgeAdd(ids: readonly ObjectId[], kind: string, target: EdgeTarget): Promise<Bulk>;
  /** Take that back for many objects. */
  objectsEdgeRemove(ids: readonly ObjectId[], kind: string, target: EdgeTarget): Promise<Bulk>;
  /** Stop pointing. Removing an edge that is not there is not an error. */
  objectEdgeRemove(id: ObjectId, kind: string, target: EdgeTarget): Promise<void>;
  /** Give an object another place it sits. The path has to be there and free. */
  objectPathAdd(id: ObjectId, at: PathAt): Promise<void>;
  /** Move a place: the same location under a new path, with what was known about it kept. */
  objectPathMove(id: ObjectId, from: string, to: string): Promise<void>;
  /** Take a place away. Only from the object that holds it. */
  objectPathRemove(id: ObjectId, path: string): Promise<void>;
  /** GET one https URL. The application's; lent to a plugin inside a press. */
  httpGet(url: string): Promise<Fetched>;
  /** Fetch a picture and store it as a cover, without writing any field. Returns the path. */
  coverFetch(url: string): Promise<string>;
  /** Write the library as a document to a file the person chose. An absolute path. */
  libraryExportFile(to: string): Promise<Exported>;
  /** Import a document from a file the person chose, through the usual review. */
  libraryImportFile(from: string): Promise<Proposal>;
  /** Every setting the library holds. */
  settingAll(): Promise<SettingRow[]>;
  /** Set a setting. Empty clears. */
  settingSet(key: string, value: string): Promise<void>;
  /** What is installed, what this library runs, and where it is. */
  libraryInfo(): Promise<LibraryInfo>;
  /** The libraries this machine opened before, the open one marked. */
  libraryRecent(): Promise<RecentLibrary[]>;
  /** Take a library off the picker's list. Its folder is not touched. */
  libraryRecentRemove(path: string): Promise<void>;
  /**
   * Open another library. The application restarts into it, so this does
   * not resolve when it works; it rejects when the folder is not there.
   */
  librarySwitch(path: string): Promise<void>;
  /** Which plugins the library runs; `null` means everything installed. Takes effect at the next open. */
  pluginsEnable(ids: readonly string[] | null): Promise<void>;
  /** Put the mounts in a new order. Every mount has to be named. */
  mountOrderSet(order: readonly { readonly namespace: string; readonly instance: number }[]): Promise<void>;
  /**
   * Store a picture, scaled to fit 512 pixels, as the object's cover, and
   * return the stored path, which `fileUrl` can serve. `found` says the application
   * picked it, not a person: it is then a source ranked after every plugin's,
   * so a shop's picture fetched later still wins.
   */
  coverSet(id: ObjectId, source: CoverSource, found?: boolean): Promise<string>;
  /**
   * Bring the library's locations back in line with the disk.
   *
   * Moves proven by hash, touches and removals are applied. Paths nothing
   * claims are reported for a plugin's scan to decide about; a removal and an
   * addition sharing a basename are a candidate for the person to confirm.
   */
  libraryReconcile(): Promise<Rescanned>;
  /**
   * Accept or decline one proposed entry.
   *
   * The review itself. A plugin that could accept its own proposal would make
   * the review a formality, which is what change sets exist to prevent.
   */
  changesAccept(change: number, accepted: boolean): Promise<void>;
  /** Accept every addition and leave every modification as it is. */
  changesAcceptAdditions(set: number): Promise<number>;
  /** Accept or decline everything in a set. */
  changesAcceptAll(set: number, accepted: boolean): Promise<number>;
  /**
   * Write what was accepted, all of it or none.
   *
   * Refused with `kind: "stale"` when a field moved since the set was built;
   * the detail names the object and field so a screen can point at it.
   */
  changesApply(set: number): Promise<Applied>;

  /**
   * Open a file with the system's own program for it. `member` names one
   * entry of the archive at `path`, copied out first. Lent to a plugin inside
   * a press, for the extensions it named.
   */
  fileOpen(path: string, member?: string | null): Promise<void>;
  /** Show where something is in the system's file manager. `""` is the root. */
  fileReveal(path: string): Promise<void>;
  /** What is in the folder downloads land in: the setting `inbox`, or the system's. */
  inboxList(): Promise<Inbox>;
  /** Where in the library each of these downloads already is, if it is. */
  inboxHeld(names: readonly string[]): Promise<(string | null)[]>;
  /** The copies of the library there are to go back to, newest first. */
  backupList(): Promise<Backup[]>;
  /** Copy the library as it is now. Kept until a person deletes it. */
  backupTake(): Promise<Backup>;
  /** Go back to a copy. Returns the one made of the library until now. */
  backupRestore(name: string): Promise<Backup>;
  backupRemove(name: string): Promise<void>;
  /**
   * When the copy was made that this library was opened from, if its own
   * database was damaged. Told once.
   */
  backupRecovered(): Promise<number | null>;
  /** What was done to the library, newest first, starting below `before`. */
  deedList(before: number | null, limit: number): Promise<Deed[]>;
  /**
   * Undo a deed, on the disk as in the library, or do again one that was
   * undone. Refused with `kind: "changed_since"` when something it touched
   * was changed after it; the detail is the later deed's id, if it was one.
   */
  deedFlip(id: number): Promise<Deed>;
  /**
   * Make everything done after the deed `since` one deed, told as the last of
   * them of this kind. False when there was nothing to make one.
   */
  deedGather(since: number, kind: string): Promise<boolean>;
  /** Give a file or folder another name on disk. Returns its new path. */
  fileRename(path: string, name: string): Promise<string>;
  /** Put files and folders into another folder. Returns their new paths. */
  fileMove(paths: readonly string[], into: string): Promise<string[]>;
  /**
   * Give many things new paths at once, or none of them. Folders on the way
   * are made; with `prune`, folders left empty go.
   */
  fileArrange(moves: readonly Relocation[], prune: boolean): Promise<Arranged>;
  /**
   * Unpack archives beside themselves. Each folder becomes one more place of
   * the archive's object; with `discard` the archive is recycled.
   */
  archiveUnpack(paths: readonly string[], discard: boolean): Promise<Unpacked>;
  /** Which of these archives already lie unpacked, compared byte for byte. */
  archiveUnpacked(paths: readonly string[]): Promise<SpareArchive[]>;
  /** Folders with nothing in them, the outermost of each. */
  folderEmpty(): Promise<string[]>;
  /** Take empty folders away. Returns how many went. */
  folderClear(folders: readonly string[]): Promise<number>;
  /** Objects whose files are all gone and that hold nothing. */
  objectPlaceless(): Promise<ObjectId[]>;
  /** Let go of many objects. Files are untouched. */
  objectsForget(ids: readonly ObjectId[]): Promise<number>;
  /** Make one object of several: `into`, knowing what the others knew. */
  objectsMerge(into: ObjectId, from: readonly ObjectId[]): Promise<void>;
  /** Make an empty folder. Returns its path. */
  folderCreate(under: string, name: string): Promise<string>;
  /** Bring files in from outside the library. Returns where they landed. */
  fileBring(from: readonly string[], into: string, take: "copy" | "move"): Promise<string[]>;
  /** Put files in the recycle bin, forgetting what sat only there if asked. */
  fileRecycle(paths: readonly string[], forget: boolean): Promise<Recycled>;
  /** Find identical files at least this large. Reads the library's content. */
  fileDuplicates(smallest: number): Promise<Duplicates>;

  /** Add a term to a vocabulary. */
  termCreate(vocab: string, label: string): Promise<Term>;
  /** Call it something else; the old name still finds it. */
  termRename(vocab: string, id: string, label: string): Promise<void>;
  termAliasAdd(vocab: string, id: string, surface: string): Promise<void>;
  termAliasRemove(vocab: string, surface: string): Promise<void>;
  /** Make one term of two. Everything pointing at `from` points at `into`. */
  termMerge(vocab: string, from: string, into: string): Promise<void>;
  /** Remove a term and every link to it. */
  termForget(vocab: string, id: string): Promise<void>;

  /** Install a plugin from a folder or an archive. Runs at the next start. */
  pluginInstall(from: string): Promise<Manifest>;
  pluginRemove(id: string): Promise<void>;
  /** Show the folder installed plugins live in. */
  pluginFolderOpen(): Promise<void>;
  /** Start the application again. Does not resolve. */
  appRestart(): Promise<void>;
}

/** Build the surface the application's own UI uses. */
export function appApiFor(invoke: Invoke): AppApi {
  return {
    objectCreate: (object) =>
      invoke(handlerName("object.create"), { object }) as Promise<ObjectId>,
    objectForget: (id) =>
      invoke(handlerName("object.forget"), { id }) as Promise<void>,
    objectValueSet: (id, field, value) =>
      invoke(handlerName("object.value.set"), { id, field, value }) as Promise<Written>,
    objectPropertyAdd: (id, property) =>
      invoke(handlerName("object.property.add"), { id, property }) as Promise<void>,
    objectPropertyRemove: (id, property) =>
      invoke(handlerName("object.property.remove"), { id, property }) as Promise<void>,
    objectsFieldSet: (ids, field, value) =>
      invoke(handlerName("objects.field.set"), { ids, field, value }) as Promise<Bulk>,
    objectsEdgeAdd: (ids, kind, target) =>
      invoke(handlerName("objects.edge.add"), { ids, kind, target }) as Promise<Bulk>,
    objectsEdgeRemove: (ids, kind, target) =>
      invoke(handlerName("objects.edge.remove"), { ids, kind, target }) as Promise<Bulk>,
    objectEdgeAdd: (id, kind, target) =>
      invoke(handlerName("object.edge.add"), { id, kind, target }) as Promise<void>,
    objectEdgeRemove: (id, kind, target) =>
      invoke(handlerName("object.edge.remove"), { id, kind, target }) as Promise<void>,
    objectPathAdd: (id, at) =>
      invoke(handlerName("object.path.add"), { id, at }) as Promise<void>,
    objectPathMove: (id, from, to) =>
      invoke(handlerName("object.path.move"), { id, from, to }) as Promise<void>,
    objectPathRemove: (id, path) =>
      invoke(handlerName("object.path.remove"), { id, path }) as Promise<void>,
    httpGet: (url) => invoke(handlerName("http.get"), { url }) as Promise<Fetched>,
    coverFetch: (url) => invoke(handlerName("cover.fetch"), { url }) as Promise<string>,
    libraryExportFile: (to) => invoke(handlerName("library.export.file"), { to }) as Promise<Exported>,
    libraryImportFile: (from) => invoke(handlerName("library.import.file"), { from }) as Promise<Proposal>,
    settingAll: () => invoke(handlerName("setting.all"), {}) as Promise<SettingRow[]>,
    settingSet: (key, value) => invoke(handlerName("setting.set"), { key, value }) as Promise<void>,
    libraryInfo: () => invoke(handlerName("library.info"), {}) as Promise<LibraryInfo>,
    libraryRecent: () => invoke(handlerName("library.recent"), {}) as Promise<RecentLibrary[]>,
    libraryRecentRemove: (path) => invoke(handlerName("library.recent.remove"), { path }) as Promise<void>,
    librarySwitch: (path) => invoke(handlerName("library.switch"), { path }) as Promise<void>,
    pluginsEnable: (ids) => invoke(handlerName("plugins.enable"), { ids }) as Promise<void>,
    mountOrderSet: (order) => invoke(handlerName("mount.order.set"), { order }) as Promise<void>,
    coverSet: (id, source, found = false) =>
      invoke(handlerName("cover.set"), { id, source, found }) as Promise<string>,
    libraryReconcile: () =>
      invoke(handlerName("library.reconcile"), {}) as Promise<Rescanned>,
    changesAccept: (change, accepted) =>
      invoke(handlerName("changes.accept"), { change, accepted }) as Promise<void>,
    changesAcceptAdditions: (set) =>
      invoke(handlerName("changes.accept.additions"), { set }) as Promise<number>,
    changesAcceptAll: (set, accepted) =>
      invoke(handlerName("changes.accept.all"), { set, accepted }) as Promise<number>,
    changesApply: (set) =>
      invoke(handlerName("changes.apply"), { set }) as Promise<Applied>,
    fileOpen: (path, member = null) => invoke(handlerName("file.open"), { path, member }) as Promise<void>,
    fileReveal: (path) => invoke(handlerName("file.reveal"), { path }) as Promise<void>,
    inboxList: () => invoke(handlerName("inbox.list"), {}) as Promise<Inbox>,
    inboxHeld: (names) => invoke(handlerName("inbox.held"), { names }) as Promise<(string | null)[]>,
    backupList: () => invoke(handlerName("backup.list"), {}) as Promise<Backup[]>,
    backupTake: () => invoke(handlerName("backup.take"), {}) as Promise<Backup>,
    backupRestore: (name) => invoke(handlerName("backup.restore"), { name }) as Promise<Backup>,
    backupRemove: (name) => invoke(handlerName("backup.remove"), { name }) as Promise<void>,
    backupRecovered: () => invoke(handlerName("backup.recovered"), {}) as Promise<number | null>,
    deedList: (before, limit) => invoke(handlerName("deed.list"), { before, limit }) as Promise<Deed[]>,
    deedFlip: (id) => invoke(handlerName("deed.flip"), { id }) as Promise<Deed>,
    deedGather: (since, kind) => invoke(handlerName("deed.gather"), { since, kind }) as Promise<boolean>,
    fileRename: (path, name) => invoke(handlerName("file.rename"), { path, name }) as Promise<string>,
    fileMove: (paths, into) => invoke(handlerName("file.move"), { paths, into }) as Promise<string[]>,
    fileArrange: (moves, prune) => invoke(handlerName("file.arrange"), { moves, prune }) as Promise<Arranged>,
    archiveUnpack: (paths, discard) => invoke(handlerName("archive.unpack"), { paths, discard }) as Promise<Unpacked>,
    archiveUnpacked: (paths) => invoke(handlerName("archive.unpacked"), { paths }) as Promise<SpareArchive[]>,
    folderEmpty: () => invoke(handlerName("folder.empty"), {}) as Promise<string[]>,
    folderClear: (folders) => invoke(handlerName("folder.clear"), { folders }) as Promise<number>,
    objectPlaceless: () => invoke(handlerName("object.placeless"), {}) as Promise<ObjectId[]>,
    objectsForget: (ids) => invoke(handlerName("objects.forget"), { ids }) as Promise<number>,
    objectsMerge: (into, from) => invoke(handlerName("objects.merge"), { into, from }) as Promise<void>,
    folderCreate: (under, name) => invoke(handlerName("folder.create"), { under, name }) as Promise<string>,
    fileBring: (from, into, take) => invoke(handlerName("file.bring"), { from, into, take }) as Promise<string[]>,
    fileRecycle: (paths, forget) => invoke(handlerName("file.recycle"), { paths, forget }) as Promise<Recycled>,
    fileDuplicates: (smallest) => invoke(handlerName("file.duplicates"), { smallest }) as Promise<Duplicates>,
    termCreate: (vocab, label) => invoke(handlerName("term.create"), { vocab, label }) as Promise<Term>,
    termRename: (vocab, id, label) => invoke(handlerName("term.rename"), { vocab, id, label }) as Promise<void>,
    termAliasAdd: (vocab, id, surface) =>
      invoke(handlerName("term.alias.add"), { vocab, id, surface }) as Promise<void>,
    termAliasRemove: (vocab, surface) =>
      invoke(handlerName("term.alias.remove"), { vocab, surface }) as Promise<void>,
    termMerge: (vocab, from, into) => invoke(handlerName("term.merge"), { vocab, from, into }) as Promise<void>,
    termForget: (vocab, id) => invoke(handlerName("term.forget"), { vocab, id }) as Promise<void>,
    pluginInstall: (from) => invoke(handlerName("plugin.install"), { from }) as Promise<Manifest>,
    pluginRemove: (id) => invoke(handlerName("plugin.remove"), { id }) as Promise<void>,
    pluginFolderOpen: () => invoke(handlerName("plugin.folder.open"), {}) as Promise<void>,
    appRestart: () => invoke(handlerName("app.restart"), {}) as Promise<void>,
  };
}

/** Build the API a plugin is handed. */
export function apiFor(invoke: Invoke): Api {
  const call = <T>(listed: string, args: Record<string, unknown>): Promise<T> =>
    invoke(handlerName(listed), args) as Promise<T>;

  return {
    objectGet: (id) => call("object.get", { id }),
    objectList: (ids) => call("object.list", { ids }),
    objectFlat: (id) => call("object.flat", { id }),
    objectIds: (after, limit, within = null) =>
      call("object.ids", { after, limit, within }),
    objectSummaries: (ids, fields = [], vocabularies = []) =>
      call("object.summaries", { ids, fields, vocabularies }),
    objectQuery: (filter, sort, offset, limit) => call("object.query", { filter, sort, offset, limit }),
    objectFacets: (filter, fields, vocabularies) =>
      call("object.facets", { filter, fields, vocabularies }),
    pluginList: () => call("plugin.list", {}),
    mountOrder: () => call("mount.order", {}),
    objectEdges: (id) => call("object.edges", { id }),
    termResolve: (vocab, surface) => call("term.resolve", { vocab, surface }),
    termList: (vocab) => call("term.list", { vocab }),
    termDetails: (vocab) => call("term.details", { vocab }),
    settingGet: (key) => call("setting.get", { key }),
    termVocabularies: () => call("term.vocabularies", {}),
    termObjects: (vocab, term) => call("term.objects", { vocab, term }),
    archiveList: (path) => call("archive.list", { path }),
    unitypackageList: (path, member = null) => call("unitypackage.list", { path, member }),
    unityProjects: (setting = null) => call("unity.projects", { setting }),
    unityImported: (project, packages, look) => call("unity.imported", { project, packages, look }),
    fsWalk: (under, depth = null) => call("fs.walk", { under, depth }),
    pathList: () => call("path.list", {}),
    fileUrl: (path) => call("file.url", { path }),
    archiveMemberUrl: (path, member) => call("archive.member.url", { path, member }),
    unitypackagePreviews: (path, member = null) => call("unitypackage.previews", { path, member }),
    hashOf: (path) => call("hash.of", { path }),
    historyOf: (id) => call("history.of", { id }),
    importPropose: (label, document) => call("import.propose", { label, document }),
    changesPending: () => call("changes.pending", {}),
    changesEntries: (set) => call("changes.entries", { set }),
  };
}
