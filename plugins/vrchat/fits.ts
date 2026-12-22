/**
 * The avatars a shop says a product fits.
 *
 * Shops say it in the title, in what can be bought, and in the tags. Where
 * none of those names an avatar, the description is read, more strictly: it is
 * prose, it links the shop's other products, and a three-letter name in it is
 * as likely a word.
 */

import type { Listing } from "./booth.js";
import { type Avatar, namedIn, withCompany } from "./roster.js";
import { readable, squeezed } from "./spelling.js";

/** The shortest name looked for in prose, by how much one character says. */
const SHORTEST_IN_PROSE = 4;
const SHORTEST_JAPANESE_IN_PROSE = 2;

function isLongEnough(spelling: string): boolean {
  const name = squeezed(spelling);
  return [...name].length >= (/^[\p{Script=Latin}\p{N}]+$/u.test(name) ? SHORTEST_IN_PROSE : SHORTEST_JAPANESE_IN_PROSE);
}

function namedInAny(texts: readonly string[], roster: readonly Avatar[]): Avatar[] {
  const certain = new Set<Avatar>();
  const doubtful = new Set<Avatar>();
  for (const text of texts) for (const avatar of namedIn(readable(text), roster)) (avatar.common ? doubtful : certain).add(avatar);
  return [...withCompany(certain, doubtful)];
}

export function fitsFrom(listing: Listing, roster: readonly Avatar[]): Avatar[] {
  const said = namedInAny([listing.title ?? "", ...(listing.variations ?? []), ...(listing.tags ?? [])], roster);
  if (said.length > 0 || listing.description === undefined) return said;
  const strict = roster.map((avatar) => ({ avatar, inProse: { ...avatar, spellings: avatar.spellings.filter(isLongEnough) } }));
  const named = namedInAny(listing.description.split("\n"), strict.map((entry) => entry.inProse));
  return strict.filter((entry) => named.includes(entry.inProse)).map((entry) => entry.avatar);
}
