/** Small things said the same way everywhere: a name, a size. */

import type { FlatObject } from "../plugin-host/commands.js";

/**
 * What to call an object that has no title.
 *
 * The last segment of its first location. A scan records where things are
 * before anybody names them, so this is the common case rather than the
 * exception, and the filename is what the person already calls it.
 *
 * `undefined` for a grouping, which has no location and genuinely has no name
 * until somebody gives it one.
 */
export function fallbackTitle(object: FlatObject): string | undefined {
  const first = object.locations[0];
  if (!first) return undefined;

  const name = first.path.split("/").filter(Boolean).pop();
  return name === "" ? undefined : name;
}

/** A size a person can read, or nothing when there is none. */
export function sizeSuffix(size: number | null): string {
  return size === null ? "" : ` · ${sizeInWords(size)}`;
}

/** A size in bytes as a person reads it: `512 B`, `2.0 KB`. */
export function sizeInWords(size: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let value = size;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${value} B` : `${value.toFixed(1)} ${units[unit]}`;
}

