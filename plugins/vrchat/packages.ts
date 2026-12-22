/**
 * Which of a product's packages to import, and for whom.
 *
 * A shop sells one outfit as a package per avatar, and the person wants the
 * one for the avatar they have. So the packages are read for the avatar each
 * is named after, and those whose base is in the library come first.
 */

import type { Api, FlatObject } from "../../src/plugin-host/commands.js";
import { BASE } from "./identifying.js";
import { heldBy, type Package } from "./reading.js";
import { AVATARS, type Avatar, namedIn, rosterFrom } from "./roster.js";
import { readable } from "./spelling.js";

export interface PackageRow {
  readonly file: Package;
  /** What the file is called, without the folders it sits in. */
  readonly name: string;
  readonly avatars: readonly Avatar[];
  /** The library holds the base of an avatar this one is for. */
  readonly ready: boolean;
}

function nameOf(file: Package): string {
  return (file.member ?? file.path).split("/").pop() ?? "";
}

/** The rows of the panel, what can be put on an avatar at hand first. */
export function rowsFrom(files: readonly Package[], roster: readonly Avatar[], bases: ReadonlySet<string>): PackageRow[] {
  const rows = files.map((file) => {
    const name = nameOf(file);
    const avatars = namedIn(readable(name.replace(/\.unitypackage$/i, "")), roster);
    return { file, name, avatars, ready: avatars.some((avatar) => bases.has(avatar.id)) };
  });
  return rows.sort((a, b) => Number(b.ready) - Number(a.ready) || a.name.localeCompare(b.name));
}

/** Which of these avatars the library holds the base of. */
async function basesAmong(api: Api, avatars: readonly Avatar[]): Promise<Set<string>> {
  const held = await Promise.all(
    avatars.map(async (avatar) =>
      avatar.isNew ? false : (await api.termObjects(AVATARS, avatar.id)).some((pointer) => pointer.kind === BASE),
    ),
  );
  return new Set(avatars.filter((_, index) => held[index]).map((avatar) => avatar.id));
}

/** Every package an object holds, and the archives that would not open. */
export async function packagesOf(
  api: Api,
  object: FlatObject,
): Promise<{ readonly rows: readonly PackageRow[]; readonly unreadable: readonly string[] }> {
  const held = await Promise.all(object.locations.map((at) => heldBy(api, at)));
  const files = held.flatMap((one) => one.packages);
  const roster = rosterFrom(await api.termDetails(AVATARS));
  const named = [...new Set(rowsFrom(files, roster, new Set()).flatMap((row) => row.avatars))];
  return { rows: rowsFrom(files, roster, await basesAmong(api, named)), unreadable: held.flatMap((one) => one.unreadable) };
}
