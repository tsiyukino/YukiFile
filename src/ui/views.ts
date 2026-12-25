/**
 * Views a person saved: what the grid was narrowed to, under a name.
 *
 * Kept in the library's settings, one key each, so they travel with the
 * library and two windows saving different views do not overwrite each other.
 * A setting is text to the core, and one a later version wrote may not read
 * here; such a view is left alone rather than shown broken.
 */

import type { SettingRow, Sort } from "../plugin-host/commands.js";
import { isNarrowed, NOTHING, type Narrowing } from "./filters.js";

const PREFIX = "view.";

export interface SavedView {
  readonly id: string;
  readonly name: string;
  readonly narrowing: Narrowing;
  readonly sort: Sort;
}

const SORTS: readonly Sort[] = ["name", "newest", "oldest"];

export function keyOf(id: string): string {
  return `${PREFIX}${id}`;
}

export function written({ name, narrowing, sort }: SavedView): string {
  return JSON.stringify({ name, narrowing, sort });
}

function rows<T>(value: unknown, reads: (row: Record<string, unknown>) => T | undefined): T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row: unknown) => {
    const read = typeof row === "object" && row !== null ? reads(row as Record<string, unknown>) : undefined;
    return read === undefined ? [] : [read];
  });
}

/** A stored narrowing, with whatever part of it does not read left out. */
function narrowingFrom(value: unknown): Narrowing {
  if (typeof value !== "object" || value === null) return NOTHING;
  const held = value as Record<string, unknown>;
  return {
    text: typeof held["text"] === "string" ? held["text"] : "",
    properties: Array.isArray(held["properties"]) ? held["properties"].filter((p): p is string => typeof p === "string") : [],
    fields: rows(held["fields"], ({ field, value }) =>
      typeof field === "string" && (typeof value === "string" || value === null) ? { field, value } : undefined,
    ),
    terms: rows(held["terms"], ({ vocab, term }) => (typeof vocab === "string" && typeof term === "string" ? { vocab, term } : undefined)),
  };
}

/** Every saved view, by name. */
export function viewsFrom(settings: readonly SettingRow[]): SavedView[] {
  return settings
    .flatMap(({ key, value }): SavedView[] => {
      if (!key.startsWith(PREFIX)) return [];
      try {
        const held = JSON.parse(value) as Record<string, unknown>;
        const narrowing = narrowingFrom(held["narrowing"]);
        // A view that narrows nothing is the library, whatever it is called.
        if (typeof held["name"] !== "string" || held["name"] === "" || !isNarrowed(narrowing)) return [];
        const sort = SORTS.find((known) => known === held["sort"]) ?? "name";
        return [{ id: key.slice(PREFIX.length), name: held["name"], narrowing, sort }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The same choices, whatever order they were made in. */
export function sameNarrowing(a: Narrowing, b: Narrowing): boolean {
  const plain = (n: Narrowing): string =>
    JSON.stringify([
      n.text.trim().toLowerCase(),
      [...n.properties].sort(),
      n.fields.map(({ field, value }) => JSON.stringify([field, value])).sort(),
      n.terms.map(({ vocab, term }) => JSON.stringify([vocab, term])).sort(),
    ]);
  return plain(a) === plain(b);
}

/** An id no view here has yet. */
export function freshId(views: readonly SavedView[]): string {
  const taken = new Set(views.map((view) => view.id));
  let n = views.length + 1;
  while (taken.has(String(n))) n += 1;
  return String(n);
}
