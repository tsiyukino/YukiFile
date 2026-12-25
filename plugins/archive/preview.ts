/** What of an archive to show first. Pure, as `panel.ts` is. */

import type { ArchiveMember } from "../../src/plugin-host/commands.js";
import { placeholderFor } from "../../src/ui/grid.js";

/** How many tiles, and how many names, are drawn. */
export const SHOWN = 200;

export interface Sorted {
  /** What can be looked at: writing first, since it is the terms of use, then pictures, then the rest. */
  readonly seen: readonly ArchiveMember[];
  readonly rest: readonly ArchiveMember[];
  readonly files: number;
  readonly unpacked: number;
}

/** What a Mac adds to every archive it makes, which nobody wants to look at. */
function isClutter(path: string): boolean {
  return path.startsWith("__MACOSX/") || path.endsWith("/.DS_Store") || path === ".DS_Store";
}

const ORDER: Readonly<Record<string, number>> = { document: 0, image: 1 };

export function sorted(members: readonly ArchiveMember[], looks: (name: string) => boolean): Sorted {
  const files = members.filter((member) => !member.is_dir && !isClutter(member.path));
  const rank = (member: ArchiveMember): number => ORDER[placeholderFor({ path: member.path, kind: "file" })] ?? 2;
  const looked = files.filter((member) => looks(member.path)).sort((a, b) => rank(a) - rank(b));
  const seen = looked.slice(0, SHOWN);
  const kept = new Set(seen);
  return {
    seen,
    rest: files.filter((member) => !kept.has(member)),
    files: files.length,
    unpacked: files.reduce((sum, member) => sum + member.size, 0),
  };
}
