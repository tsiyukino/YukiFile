/**
 * Reading the names inside a product, from disk.
 *
 * A product is a file or a folder, and what is sold sits up to three deep: a
 * Unity package, in a zip, in the folder it was downloaded to. Each layer is
 * listed without unpacking it. An archive that cannot be listed -- a rar, a
 * download that stopped halfway -- costs its contents and not the product:
 * its own name still counts.
 */

import type { Api, Location } from "../../src/plugin-host/commands.js";
import type { Evidence } from "./identify.js";

/** One Unity package a product holds, loose or in an archive. */
export interface Package {
  /** The file on disk, from the library's root. */
  readonly path: string;
  /** Inside which archive member, when the file on disk is an archive. */
  readonly member: string | undefined;
  readonly size: number | null;
}

/** What a product was found to hold. */
export interface Held {
  /** Every file, on disk and in archives, below the product. */
  readonly files: readonly string[];
  readonly packages: readonly Package[];
  /** Archives that could not be listed, from the library's root. */
  readonly unreadable: readonly string[];
}

const PACKAGE = /\.unitypackage$/i;
const ZIP = /\.zip$/i;

type ListingApi = Pick<Api, "fsWalk" | "archiveList">;

/** Everything a product holds, down to the packages in its archives. */
export async function heldBy(api: ListingApi, at: Pick<Location, "path" | "kind"> & { readonly size?: number | null }): Promise<Held> {
  const onDisk =
    at.kind === "file"
      ? [{ path: at.path, name: "", size: at.size ?? null }]
      : (await api.fsWalk(at.path)).flatMap((entry) =>
          entry.kind === "file" ? [{ path: `${at.path}/${entry.path}`, name: entry.path, size: entry.size }] : [],
        );

  const files = onDisk.filter((file) => file.name !== "").map((file) => file.name);
  const packages: Package[] = [];
  const unreadable: string[] = [];
  for (const file of onDisk) {
    if (PACKAGE.test(file.path)) packages.push({ path: file.path, member: undefined, size: file.size });
    if (!ZIP.test(file.path)) continue;
    try {
      for (const member of await api.archiveList(file.path)) {
        if (member.is_dir) continue;
        files.push(member.path);
        if (PACKAGE.test(member.path)) packages.push({ path: file.path, member: member.path, size: member.size });
      }
    } catch {
      unreadable.push(file.path);
    }
  }
  return { files, packages, unreadable };
}

/** The names inside a product, for `identify` to judge. */
export async function evidenceFor(
  api: ListingApi & Pick<Api, "unitypackageList">,
  at: Parameters<typeof heldBy>[1],
): Promise<{ readonly evidence: Evidence; readonly unreadable: readonly string[] }> {
  const held = await heldBy(api, at);
  const assets: string[] = [];
  const unreadable = [...held.unreadable];
  for (const found of held.packages) {
    try {
      const listed = await api.unitypackageList(found.path, found.member ?? null);
      for (const asset of listed) if (asset.size !== null) assets.push(asset.path);
    } catch {
      unreadable.push(found.member ? `${found.path} (${found.member})` : found.path);
    }
  }
  return { evidence: { path: at.path, files: held.files, assets }, unreadable };
}
