/**
 * The avatars a name can be recognised as.
 *
 * What the library's own vocabulary holds, then the publicly sold ones in
 * `avatars.json` it does not hold yet. The library's names win: an avatar it
 * already has under any shared spelling is that avatar, so a scan never makes
 * a second `Kikyo` beside a person's `桔梗`, and a starter name is added to the
 * vocabulary only once a file on disk says it.
 */

import type { TermDetail } from "../../src/plugin-host/commands.js";
import starter from "./avatars.json";
import { type Readable, says, squeezed } from "./spelling.js";

/** The vocabulary avatars are kept in. */
export const AVATARS = "avatar";

export interface Avatar {
  readonly id: string;
  readonly label: string;
  /** Every way it may be written, its label included. */
  readonly spellings: readonly string[];
  /** Also an ordinary word: named only in the company of other avatars. */
  readonly common: boolean;
  /** Not in the library's vocabulary yet. */
  readonly isNew: boolean;
}

/** A name as the public list writes it. */
export interface Known {
  readonly label: string;
  readonly aliases: readonly string[];
  readonly common?: boolean;
}

/** An id out of a name: lowercase, with dashes. */
export function idOf(label: string): string {
  return label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-");
}

/** The library's avatars and the public ones it does not hold. */
export function rosterFrom(terms: readonly TermDetail[], known: readonly Known[] = starter.avatars): Avatar[] {
  const held = terms.map((term) => ({
    id: term.id,
    label: term.label,
    spellings: [term.label, ...term.aliases],
    common: false,
    isNew: false,
  }));
  const taken = new Set(terms.map((term) => term.id));

  const added: Avatar[] = [];
  for (const avatar of known) {
    const spellings = [avatar.label, ...avatar.aliases];
    const keys = new Set(spellings.map(squeezed));
    const same = held.find((term) => [term.id, ...term.spellings].some((spelling) => keys.has(squeezed(spelling))));
    if (same) {
      // Read by the public spellings too, but the vocabulary stays as it is.
      same.spellings.push(...spellings);
      same.common ||= avatar.common ?? false;
    } else if (!taken.has(idOf(avatar.label))) {
      added.push({ id: idOf(avatar.label), label: avatar.label, spellings, common: avatar.common ?? false, isNew: true });
    }
  }
  return [...held, ...added];
}

/** Every avatar a text names. */
export function namedIn(text: Readable, roster: readonly Avatar[]): Avatar[] {
  return roster.filter((avatar) => avatar.spellings.some((spelling) => says(text, spelling)));
}

/** The names that are certain, and those that are only once another is. */
export function withCompany(certain: ReadonlySet<Avatar>, doubtful: ReadonlySet<Avatar>): Set<Avatar> {
  return certain.size === 0 ? new Set() : new Set([...certain, ...doubtful]);
}

/** What the import contract needs to add the avatars the library lacks. */
export function termsFor(
  avatars: Iterable<Avatar>,
): { vocab: string; id: string; label: string; aliases: string[] }[] {
  return [...avatars]
    .filter((avatar) => avatar.isNew)
    .map((avatar) => ({
      vocab: AVATARS,
      id: avatar.id,
      label: avatar.label,
      aliases: avatar.spellings.filter((spelling) => spelling !== avatar.label),
    }));
}

/** How the import contract names a term an edge points at. */
export function termRef(avatar: Pick<Avatar, "id">): string {
  return `${AVATARS}:${avatar.id}`;
}
