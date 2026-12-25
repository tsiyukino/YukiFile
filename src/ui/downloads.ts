/**
 * What of the downloads is worth showing, and how a person likes it brought in.
 *
 * A downloads folder holds everything a browser ever saved. What belongs in a
 * library is what the library already holds more of: the kinds of file its
 * objects are, and those its plugins say they open. Nobody has to tell it.
 */

import type { Download, KnownPath } from "../plugin-host/commands.js";
import type { Manifest } from "../plugin-host/types.js";
import { extensionOf } from "./look.js";

/** The setting naming another folder than the system's own. */
export const INBOX = "inbox";
/** The setting the last choices are kept under. */
export const HABITS = "inbox.how";

/** How things are brought in, as it was done last. */
export interface Habits {
  /** The folder they go into. `""` is the root. */
  readonly into: string;
  /** Leave the originals where they were downloaded. */
  readonly copy: boolean;
  /** What becomes of an archive: kept as it is, unpacked beside itself, or unpacked and recycled. */
  readonly archives: "keep" | "unpack" | "swap";
  /**
   * What follows: a plugin's scan, by its command's key, `"entry"` to record
   * each as it is, `""` for nothing. Not said until a person has chosen.
   */
  readonly then: string | undefined;
}

export const USUAL: Habits = { into: "", copy: false, archives: "keep", then: undefined };

/** What follows when nobody has said: the scan, when there is no doubt which. */
export function whatFollows({ then }: Habits, scans: readonly { readonly key: string }[]): string {
  if (then === "" || then === "entry" || scans.some((scan) => scan.key === then)) return then as string;
  return scans.length === 1 && scans[0] ? scans[0].key : "entry";
}

export function habitsFrom(stored: string | null | undefined): Habits {
  if (!stored) return USUAL;
  try {
    const held = JSON.parse(stored) as Partial<Record<keyof Habits, unknown>>;
    return {
      into: typeof held.into === "string" ? held.into : USUAL.into,
      copy: held.copy === true,
      archives: held.archives === "unpack" || held.archives === "swap" ? held.archives : "keep",
      then: typeof held.then === "string" ? held.then : USUAL.then,
    };
  } catch {
    return USUAL;
  }
}

/** What browsers call a file they are not done with. */
const UNFINISHED = new Set(["crdownload", "part", "partial", "download", "opdownload", "tmp"]);

export function isFinished(item: Download): boolean {
  return item.kind === "folder" || !UNFINISHED.has(extensionOf(item.name));
}

/** The kinds of file a library is made of. */
export interface Kinds {
  readonly extensions: ReadonlySet<string>;
  readonly folders: boolean;
}

export function kindsOf(known: readonly KnownPath[], plugins: readonly Manifest[]): Kinds {
  const extensions = new Set(plugins.flatMap(({ contributes }) => [...(contributes?.archives ?? []), ...(contributes?.opens ?? [])]));
  for (const { path } of known) extensions.add(extensionOf(path));
  // What has none is nearly always a folder.
  return { folders: extensions.delete(""), extensions };
}

export function isOneOf(item: Download, { extensions, folders }: Kinds): boolean {
  return item.kind === "folder" ? folders : extensions.has(extensionOf(item.name));
}
