/**
 * Looks: an avatar and what it wears, under a name.
 *
 * A look is a term in a vocabulary of its own, and everything in it points at
 * it. That is all the library has to know: it can be filtered by, renamed and
 * taken apart in the places every other name can. What it is *for* is
 * dressing the avatar again in another project, which is this plugin's part.
 */

import { t } from "../../src/i18n/index.js";
import type { Api, ObjectId, Summary } from "../../src/plugin-host/commands.js";
import type { PackageRow } from "./packages.js";
import { idOf } from "./roster.js";
import type { Slot } from "./wardrobe.js";

export const LOOKS = "look";
/** What a thing is to a look it belongs to. */
export const WORN = "worn";

export interface Look {
  readonly id: string;
  readonly label: string;
  /** Everything in it, the avatar itself included when it is here. */
  readonly items: readonly ObjectId[];
}

export async function looksOf(api: Api): Promise<Look[]> {
  const terms = (await api.termDetails(LOOKS)).filter((term) => term.uses > 0);
  const looks = await Promise.all(
    terms.map(async ({ id, label }) => {
      const pointers = await api.termObjects(LOOKS, id);
      return { id, label, items: [...new Set(pointers.map((pointer) => pointer.object))] };
    }),
  );
  return looks.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The looks of one avatar: those its base is in. One with no base in it, for
 * an avatar the library does not hold, is anybody's it has something for.
 */
export function looksFor(slot: Slot, looks: readonly Look[], slots: readonly Slot[]): Look[] {
  const bases = new Set(slots.flatMap(({ base }) => base ?? []));
  return looks.filter(({ items }) =>
    items.some((item) => bases.has(item)) ? slot.base !== undefined && items.includes(slot.base) : items.some((item) => slot.onDisk.includes(item)),
  );
}

/** An id no look has yet: two called the same are still two. */
export function newId(name: string, taken: readonly Pick<Look, "id">[]): string {
  const id = idOf(name).replace(/^-+|-+$/g, "") || LOOKS;
  for (let n = 1; ; n += 1) {
    const free = n === 1 ? id : `${id}-${n}`;
    if (!taken.some((look) => look.id === free)) return free;
  }
}

/** The document that makes a look. */
export function lookDocument(id: string, label: string, paths: readonly string[]): string {
  return JSON.stringify({
    version: 1,
    source: "wardrobe",
    terms: [{ vocab: LOOKS, id, label, aliases: [] }],
    objects: paths.map((path) => ({ paths: [path], values: {}, edges: [{ kind: WORN, term: `${LOOKS}:${id}` }] })),
  });
}

/** Keep these as a look. The avatar's own base goes in with them. */
export async function keepLook(api: Api, label: string, items: readonly Summary[], base: ObjectId | undefined): Promise<void> {
  const taken = await api.termDetails(LOOKS);
  const held = base === undefined ? [] : await api.objectSummaries([base]);
  const paths = [...held, ...items].flatMap(({ path }) => path ?? []);
  await api.importPropose(t("Look: {name}", { name: label }), lookDocument(newId(label, taken), label, paths));
}

/** The package to import for an avatar: its own, else one for anybody. */
export function packageFor(rows: readonly PackageRow[], avatar: string): PackageRow | undefined {
  return rows.find((row) => row.avatars.some(({ id }) => id === avatar)) ?? rows.find((row) => row.avatars.length === 0) ?? rows[0];
}
