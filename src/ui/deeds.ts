/**
 * What somebody did, as a sentence, and which of it comes next to undo.
 *
 * The journal keeps a command's name and the few facts it gave about itself.
 * Turning those into words is done here, when they are read, so that last
 * week's changes read in today's language.
 */

import {
  ArchiveIcon,
  DiffIcon,
  DownloadIcon,
  FileDirectoryFillIcon,
  FileMovedIcon,
  FileZipIcon,
  GitMergeIcon,
  HeartFillIcon,
  HeartIcon,
  ImageIcon,
  LinkIcon,
  PencilIcon,
  PlusIcon,
  SyncIcon,
  TagIcon,
  TrashIcon,
  UnlinkIcon,
  type Icon,
} from "@primer/octicons-react";

import { label, t, tn, word } from "../i18n/index.js";
import type { Deed, ObjectId } from "../plugin-host/commands.js";
import { FAVOURITE } from "./filters.js";

export interface Told {
  readonly icon: Icon;
  readonly title: string;
  readonly detail?: string | undefined;
}

/** A deed's facts, read without trusting them: an older version wrote some. */
class Facts {
  constructor(private readonly detail: Readonly<Record<string, unknown>>) {}

  text(name: string): string {
    const value = this.detail[name];
    return typeof value === "string" ? value : "";
  }
  count(name: string): number {
    const value = this.detail[name];
    return typeof value === "number" ? value : 0;
  }
  get name(): string {
    return this.text("name") || t("Untitled");
  }
  /** The field without whose it is: `vrchat#1/category` is the category. */
  get field(): string {
    return label(this.text("field").split("/").pop() ?? "");
  }
  get folder(): string {
    return this.text("into") || t("the library root");
  }
  /** A link as its own label has it: "Fits avatar: Karin". */
  get link(): string {
    const kind = this.text("vocab") ? `${this.text("kind")} ${this.text("vocab")}` : this.text("kind");
    return `${label(kind)}: ${this.text("target")}`;
  }
}

/** One thing or several: `one` when the command named it. */
function named(facts: Facts, one: (name: string) => string, many: (n: number) => string): string {
  return facts.text("name") !== "" ? one(facts.name) : many(facts.count("count"));
}

const TOLD: Readonly<Record<string, (facts: Facts) => Told>> = {
  "object.create": (f) => ({ icon: PlusIcon, title: t("Added {name}", { name: f.name }) }),
  "object.forget": (f) => ({ icon: UnlinkIcon, title: t("Forgot {name}", { name: f.name }) }),
  "object.value.set": (f) => ({ icon: PencilIcon, title: t("Changed {field} of {name}", { field: f.field, name: f.name }) }),
  "object.property.add": (f) => ({
    icon: PlusIcon,
    title: t("Said that {name} is {what}", { name: f.name, what: word(f.text("property")) }),
  }),
  "object.property.remove": (f) => ({
    icon: UnlinkIcon,
    title: t("Said that {name} is not {what}", { name: f.name, what: word(f.text("property")) }),
  }),
  "object.edge.add": (f) => ({ icon: LinkIcon, title: t("Linked {name}", { name: f.name }), detail: f.link }),
  "object.edge.remove": (f) => ({ icon: UnlinkIcon, title: t("Unlinked {name}", { name: f.name }), detail: f.link }),
  "object.path.add": (f) => ({ icon: LinkIcon, title: t("Gave {name} another location", { name: f.name }), detail: f.text("path") }),
  "object.path.move": (f) => ({
    icon: FileMovedIcon,
    title: t("Said where {name} went", { name: f.name }),
    detail: `${f.text("path")} → ${f.text("to")}`,
  }),
  "object.path.remove": (f) => ({ icon: UnlinkIcon, title: t("Took a location from {name}", { name: f.name }), detail: f.text("path") }),
  "objects.field.set": (f) =>
    f.text("field") === FAVOURITE
      ? marked(f)
      : {
          icon: PencilIcon,
          title:
            f.text("value") === ""
              ? tn(f.count("count"), "Cleared {field} on 1 object", "Cleared {field} on {n} objects", { field: f.field })
              : tn(f.count("count"), "Set {field} to {value} on 1 object", "Set {field} to {value} on {n} objects", {
                  field: f.field,
                  value: f.text("value"),
                }),
        },
  "objects.edge.add": (f) => ({ icon: LinkIcon, title: tn(f.count("count"), "Linked 1 object", "Linked {n} objects"), detail: f.link }),
  "objects.edge.remove": (f) => ({
    icon: UnlinkIcon,
    title: tn(f.count("count"), "Unlinked 1 object", "Unlinked {n} objects"),
    detail: f.link,
  }),
  "cover.set": (f) => ({ icon: ImageIcon, title: t("Chose a cover for {name}", { name: f.name }) }),
  "term.create": (f) => ({ icon: TagIcon, title: t("Made the name {name}", { name: f.name }), detail: label(f.text("vocab")) }),
  "term.rename": (f) => ({ icon: TagIcon, title: t("Renamed {name} to {to}", { name: f.name, to: f.text("to") }), detail: label(f.text("vocab")) }),
  "term.alias.add": (f) => ({ icon: TagIcon, title: t("Gave {name} the spelling {to}", { name: f.name, to: f.text("to") }), detail: label(f.text("vocab")) }),
  "term.alias.remove": (f) => ({ icon: TagIcon, title: t("Dropped the spelling {name}", { name: f.name }), detail: label(f.text("vocab")) }),
  "term.merge": (f) => ({ icon: TagIcon, title: t("Merged {name} into {to}", { name: f.name, to: f.text("to") }), detail: label(f.text("vocab")) }),
  "term.forget": (f) => ({ icon: TagIcon, title: t("Removed the name {name}", { name: f.name }), detail: label(f.text("vocab")) }),
  "changes.apply": (f) => ({
    icon: DiffIcon,
    title: tn(f.count("count"), "Applied 1 reviewed change", "Applied {n} reviewed changes"),
    detail: f.text("label"),
  }),
  "library.reconcile": (f) => ({
    icon: SyncIcon,
    title: t("Matched the library to the disk"),
    detail: [t("{n} moved", { n: f.count("moved") }), t("{n} gone", { n: f.count("removed") })].join(t(", ")),
  }),
  "import.propose": (f) => ({ icon: DownloadIcon, title: label(f.text("label")) || t("Filled in by a plugin"), detail: taken(f) }),
  "library.import.file": (f) => ({ icon: DownloadIcon, title: t("Imported {name}", { name: f.text("label") }), detail: taken(f) }),
  "file.rename": (f) => ({ icon: PencilIcon, title: t("Renamed {name} to {to}", { name: f.name, to: f.text("to") }) }),
  "file.move": (f) => ({
    icon: FileMovedIcon,
    title: named(
      f,
      (name) => t("Moved {name} to {folder}", { name, folder: f.folder }),
      (n) => tn(n, "Moved 1 item to {folder}", "Moved {n} items to {folder}", { folder: f.folder }),
    ),
  }),
  "file.arrange": (f) => ({
    icon: FileMovedIcon,
    title: named(
      f,
      (name) => t("Rearranged {name}", { name }),
      (n) => tn(n, "Rearranged 1 item", "Rearranged {n} items"),
    ),
    detail:
      f.count("cleared") > 0
        ? tn(f.count("cleared"), "1 empty folder cleared away", "{n} empty folders cleared away")
        : undefined,
  }),
  "folder.clear": (f) => ({
    icon: TrashIcon,
    title: named(
      f,
      (name) => t("Cleared away the empty folder {name}", { name }),
      (n) => tn(n, "Cleared away 1 empty folder", "Cleared away {n} empty folders"),
    ),
  }),
  "archive.unpack": (f) => ({
    icon: FileZipIcon,
    title: named(
      f,
      (name) => t("Unpacked {name}", { name }),
      (n) => tn(n, "Unpacked 1 archive", "Unpacked {n} archives"),
    ),
  }),
  "objects.forget": (f) => ({
    icon: UnlinkIcon,
    title: named(
      f,
      (name) => t("Forgot {name}", { name }),
      (n) => tn(n, "Forgot 1 entry", "Forgot {n} entries"),
    ),
  }),
  "objects.merge": (f) => ({
    icon: GitMergeIcon,
    title: tn(f.count("count"), "Made 1 more entry part of {name}", "Made {n} more entries part of {name}", { name: f.name }),
  }),
  "folder.create": (f) => ({ icon: FileDirectoryFillIcon, title: t("Made the folder {name}", { name: f.text("path") || f.name }) }),
  "file.bring": (f) => ({
    icon: ArchiveIcon,
    title: named(
      f,
      (name) => t("Brought {name} into {folder}", { name, folder: f.folder }),
      (n) => tn(n, "Brought 1 item into {folder}", "Brought {n} items into {folder}", { folder: f.folder }),
    ),
  }),
  "file.recycle": (f) => ({
    icon: TrashIcon,
    title: named(
      f,
      (name) => t("Moved {name} to the recycle bin", { name }),
      (n) => tn(n, "Moved 1 item to the recycle bin", "Moved {n} items to the recycle bin"),
    ),
  }),
};

/** Marking a favourite is a field written, and does not read like one. */
function marked(f: Facts): Told {
  const on = f.text("value") !== "";
  return {
    icon: on ? HeartFillIcon : HeartIcon,
    title: named(
      f,
      (name) => (on ? t("Added {name} to favourites", { name }) : t("Took {name} out of favourites", { name })),
      (n) => (on ? tn(n, "Added to favourites", "Added {n} to favourites") : tn(n, "Taken out of favourites", "Took {n} out of favourites")),
    ),
  };
}

/** What an import took in. */
function taken(f: Facts): string {
  const parts = [];
  if (f.count("created") > 0) parts.push(tn(f.count("created"), "1 object added", "{n} objects added"));
  if (f.count("written") > 0) parts.push(tn(f.count("written"), "1 value filled in", "{n} values filled in"));
  return parts.join(t(", "));
}

/** A deed in words. One this version does not know is shown by its name. */
export function tell(deed: Deed): Told {
  return TOLD[deed.kind]?.(new Facts(deed.detail)) ?? { icon: DiffIcon, title: deed.kind };
}

/** The object a deed was done to, while the library still has it. */
export function objectOf(deed: Deed): ObjectId | undefined {
  const id = deed.detail["object"];
  const gone = deed.kind === "object.forget" ? deed.undone === null : deed.kind === "object.create" && deed.undone !== null;
  return typeof id === "string" && !gone ? id : undefined;
}

/** What Ctrl Z takes back: the last thing done that still stands. `deeds` is newest first. */
export function nextToUndo(deeds: readonly Deed[]): Deed | undefined {
  return deeds.find((deed) => deed.undone === null);
}

/**
 * What Ctrl Y does again: what was undone last, until something new is done.
 *
 * After something new, what was undone before it is a road not taken. It can
 * still be done again from the list, where a person sees what they ask for.
 */
export function nextToRedo(deeds: readonly Deed[]): Deed | undefined {
  const last = nextToUndo(deeds)?.at ?? 0;
  const undone = deeds.filter((deed) => deed.undone !== null && deed.undone >= last);
  return undone.sort((a, b) => (b.undone ?? 0) - (a.undone ?? 0))[0];
}

/** Whether a deed is the one a report tells of: the newest, and of its kind. */
export function tellsOf(kind: string, deed: Deed | undefined): deed is Deed {
  return deed !== undefined && deed.undone === null && deed.reversible && deed.kind.startsWith(kind);
}
