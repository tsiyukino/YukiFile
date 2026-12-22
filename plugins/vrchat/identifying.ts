/**
 * Reading products and proposing what they turned out to be.
 *
 * Into empty fields only. A category or a vendor a person or a shop already
 * gave is not proposed over: a name out of a folder is weaker evidence than
 * either, and a review queue full of folder names is a queue nobody reads.
 */

import type { Api, Edge, FlatObject, ObjectId } from "../../src/plugin-host/commands.js";
import { type Identity, identify } from "./identify.js";
import { evidenceFor } from "./reading.js";
import { AVATARS, type Avatar, rosterFrom, termRef, termsFor } from "./roster.js";

/** What a product is to an avatar it has files for, and to the one it is. */
export const OWNED = "owned";
export const BASE = "base";
/** What the shop says it fits, whether or not the file was downloaded. */
export const SUPPORTS = "supports";

/** How many products are written at a time: a long run that stops keeps what it did. */
const BATCH = 20;

/** What a run did, for whoever pressed the button to put into words. */
export interface Identified {
  readonly read: number;
  /** Products that got at least one new fact. */
  readonly named: number;
  readonly unreadable: readonly string[];
}

/** The fields the plugin's own property holds on an object. */
function own(object: FlatObject): Readonly<Record<string, string>> {
  return object.regions.find((region) => region.property === "vrchat" && region.instance === 1)?.fields ?? {};
}

/** Whether an object is linked to an avatar by what is on disk. */
export function hasAvatar(edges: readonly Edge[]): boolean {
  return edges.some((edge) => edge.target === "term" && edge.vocab === AVATARS && (edge.kind === OWNED || edge.kind === BASE));
}

/** Whether reading the files could still fill something in. */
export function isLacking(object: FlatObject, edges: readonly Edge[]): boolean {
  return !hasAvatar(edges) || !own(object)["category"] || (object.shared["vendor"] ?? []).length === 0;
}

/** One product's record for the import, or nothing when nothing is new. */
export function recordFor(object: FlatObject, edges: readonly Edge[], identity: Identity): Record<string, unknown> | undefined {
  const values: Record<string, string> = {};
  if (identity.vendor && (object.shared["vendor"] ?? []).length === 0) values["vrchat#1/vendor"] = identity.vendor;
  if (identity.category && !own(object)["category"]) values["vrchat#1/category"] = identity.category;

  const linked = (avatar: Avatar, kind: string): boolean =>
    edges.some((edge) => edge.target === "term" && edge.vocab === AVATARS && edge.term === avatar.id && edge.kind === kind);
  const links = [
    ...identity.avatars.map((avatar) => ({ avatar, kind: OWNED })),
    ...(identity.base ? [{ avatar: identity.base, kind: BASE }] : []),
  ].filter(({ avatar, kind }) => !linked(avatar, kind));

  if (links.length === 0 && Object.keys(values).length === 0) return undefined;
  return {
    paths: [object.locations[0]?.path],
    properties: ["vrchat"],
    values,
    edges: links.map(({ avatar, kind }) => ({ kind, term: termRef(avatar) })),
    reason: "read from the names inside its packages",
  };
}

/** Read these products and write what their files say. */
export async function identifyObjects(
  api: Api,
  ids: readonly ObjectId[],
  progress?: (done: number, total: number) => void,
): Promise<Identified> {
  const roster = rosterFrom(await api.termDetails(AVATARS));
  const unreadable: string[] = [];
  let named = 0;
  let records: Record<string, unknown>[] = [];
  let found = new Set<Avatar>();
  const write = async (): Promise<void> => {
    if (records.length === 0) return;
    const document = { version: 1, source: "vrchat files", terms: termsFor(found), objects: records };
    await api.importPropose("Read from files", JSON.stringify(document));
    named += records.length;
    records = [];
    found = new Set();
  };

  for (const [index, id] of ids.entries()) {
    progress?.(index, ids.length);
    const [object, edges] = await Promise.all([api.objectFlat(id), api.objectEdges(id)]);
    const at = object.locations[0];
    if (!at) continue;
    const { evidence, unreadable: missed } = await evidenceFor(api, at);
    unreadable.push(...missed);
    const identity = identify(evidence, roster, own(object)["category"]);
    const record = recordFor(object, edges, identity);
    if (!record) continue;
    records.push(record);
    for (const avatar of [...identity.avatars, ...(identity.base ? [identity.base] : [])]) found.add(avatar);
    if (records.length >= BATCH) await write();
  }
  await write();
  progress?.(ids.length, ids.length);
  return { read: ids.length, named, unreadable };
}
