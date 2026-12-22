/**
 * What each avatar has to wear, out of what points at it.
 *
 * Two sets, kept apart. What is on disk answers "what can I put on it now";
 * what a shop lists and nobody downloaded the fit for is a different answer,
 * and mixing them is how a person ends up unpacking a zip for nothing.
 */

import type { Api, ObjectId, Pointer, Summary, TermDetail } from "../../src/plugin-host/commands.js";
import { BASE, OWNED, SUPPORTS } from "./identifying.js";
import { AVATARS } from "./roster.js";

export interface Slot {
  readonly id: string;
  readonly label: string;
  /** Products with files for this avatar. */
  readonly onDisk: readonly ObjectId[];
  /** Products the shop says fit it, with no such file here. */
  readonly listed: readonly ObjectId[];
  /** The avatar itself, when the library holds it. */
  readonly base: ObjectId | undefined;
}

/** One avatar's slot, from everything pointing at it. */
export function slotFrom(avatar: Pick<TermDetail, "id" | "label">, pointers: readonly Pointer[]): Slot {
  const of = (kind: string): ObjectId[] => pointers.filter((pointer) => pointer.kind === kind).map((pointer) => pointer.object);
  const onDisk = [...new Set(of(OWNED))];
  return {
    id: avatar.id,
    label: avatar.label,
    onDisk,
    listed: [...new Set(of(SUPPORTS))].filter((object) => !onDisk.includes(object)),
    base: of(BASE)[0],
  };
}

/** Avatars at hand first, then the ones with most to wear. */
export function inOrder(slots: readonly Slot[]): Slot[] {
  return slots
    .filter((slot) => slot.base !== undefined || slot.onDisk.length + slot.listed.length > 0)
    .sort(
      (a, b) =>
        Number(b.base !== undefined) - Number(a.base !== undefined) ||
        b.onDisk.length - a.onDisk.length ||
        b.listed.length - a.listed.length ||
        a.label.localeCompare(b.label),
    );
}

export async function slotsOf(api: Api): Promise<Slot[]> {
  const avatars = (await api.termDetails(AVATARS)).filter((avatar) => avatar.uses > 0);
  return inOrder(await Promise.all(avatars.map(async (avatar) => slotFrom(avatar, await api.termObjects(AVATARS, avatar.id)))));
}

export interface Shelf {
  /** Empty when nobody said what the things on it are. */
  readonly category: string;
  readonly rows: readonly Summary[];
}

/** Products by category, the fullest shelf first and the unsorted one last. */
export function shelvesOf(rows: readonly Summary[]): Shelf[] {
  const shelves = new Map<string, Summary[]>();
  for (const row of rows) {
    const { category = "", ...facets } = row.facets ?? {};
    // The shelf says the category; a card on it repeating that says nothing.
    shelves.set(category, [...(shelves.get(category) ?? []), { ...row, facets }]);
  }
  return [...shelves]
    .map(([category, held]) => ({ category, rows: held }))
    .sort((a, b) => Number(a.category === "") - Number(b.category === "") || b.rows.length - a.rows.length);
}
