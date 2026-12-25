/**
 * Which products went into which Unity project.
 *
 * Asked by the GUIDs Unity gave the assets, which importing keeps, so what a
 * person renamed or moved in the project is found all the same. Shops put
 * things of their own in every package they sell -- a logo, a shader -- so
 * having one file of a package says nothing; having most of it does.
 */

import type { Api, Imported, Look, ObjectId, PackageAt, UnityProject } from "../../src/plugin-host/commands.js";
import { settingKey } from "../../src/plugin-host/types.js";
import type { Package } from "./reading.js";
import { PLUGIN } from "./vrchat.js";

/** The setting naming a folder of projects the Hub does not list. */
export const PROJECTS_SETTING = settingKey(PLUGIN, "projects");

/** `whole`: it was imported. `part`: some of it, or another version. */
export type Share = "whole" | "part";

/** A file or two missing is a readme somebody deleted. */
const WHOLE = 0.95;
/** Under this it is what the shop puts in everything. */
const PART = 0.34;

export function shareOf(imported: Imported | null): Share | undefined {
  if (!imported || imported.total === 0) return undefined;
  const share = imported.present / imported.total;
  if (share >= WHOLE) return "whole";
  return share >= PART ? "part" : undefined;
}

/** What is asked about, for packages listed as the panel lists them. */
export function asked(files: readonly Package[]): PackageAt[] {
  return files.map(({ path, member }) => ({ path, member: member ?? null }));
}

export function projectsOf(api: Api): Promise<UnityProject[]> {
  return api.unityProjects(PROJECTS_SETTING);
}

/** How many ids, packages or archives are asked about at a time. */
const PAGE = 500;
const BATCH = 25;
const AT_ONCE = 6;

/** One product and the packages in it. A product without one is not here. */
export interface Stocked {
  readonly id: ObjectId;
  readonly packages: readonly PackageAt[];
}

/** Everything with any of these properties. */
export async function productsOf(api: Api, properties: readonly string[] = ["vrchat"]): Promise<Set<ObjectId>> {
  const ids = new Set<ObjectId>();
  for (let offset = 0; ; offset += PAGE) {
    const page = await api.objectQuery({ properties }, "name", offset, PAGE);
    for (const id of page.ids) ids.add(id);
    if (page.ids.length === 0 || ids.size >= page.total) return ids;
  }
}

/** Which object a file belongs to: the one at the nearest folder above it. */
export function ownerOf(path: string, at: ReadonlyMap<string, ObjectId>): ObjectId | undefined {
  for (let end = path.length; end > 0; end = path.lastIndexOf("/", end - 1)) {
    const owner = at.get(path.slice(0, end));
    if (owner !== undefined) return owner;
  }
  return undefined;
}

/**
 * Every product that has a package, loose or zipped.
 *
 * One walk of the whole library rather than one a product: asking about two
 * hundred products one by one is two hundred walks.
 */
export async function stockOf(api: Api): Promise<Stocked[]> {
  const [products, known, walked] = await Promise.all([productsOf(api), api.pathList(), api.fsWalk(null)]);
  const at = new Map(known.filter(({ object }) => products.has(object)).map(({ path, object }) => [path, object]));
  const held = new Map<ObjectId, PackageAt[]>();
  const put = (id: ObjectId, found: PackageAt): void => void held.set(id, [...(held.get(id) ?? []), found]);

  const archives: { readonly id: ObjectId; readonly path: string }[] = [];
  for (const { path, kind } of walked) {
    const isPackage = /\.unitypackage$/i.test(path);
    if (kind !== "file" || !(isPackage || /\.zip$/i.test(path))) continue;
    const id = ownerOf(path, at);
    if (id === undefined) continue;
    if (isPackage) put(id, { path, member: null });
    else archives.push({ id, path });
  }
  for (let next = 0; next < archives.length; next += AT_ONCE) {
    await Promise.all(
      archives.slice(next, next + AT_ONCE).map(async ({ id, path }) => {
        // One that cannot be listed is said where it is opened, on its page.
        const members = await api.archiveList(path).catch(() => []);
        for (const member of members) if (/\.unitypackage$/i.test(member.path)) put(id, { path, member: member.path });
      }),
    );
  }
  return [...held].map(([id, packages]) => ({ id, packages }));
}

/** What a project has of each product: the most it has of any one package. */
export function sharesOf(stock: readonly Stocked[], answers: readonly (Imported | null)[]): Map<ObjectId, Share> {
  const shares = new Map<ObjectId, Share>();
  let next = 0;
  for (const { id, packages } of stock) {
    const found = packages.map(() => shareOf(answers[next++] ?? null));
    if (found.includes("whole")) shares.set(id, "whole");
    else if (found.includes("part")) shares.set(id, "part");
  }
  return shares;
}

/**
 * Ask one project about the whole stock.
 *
 * In batches, since the first time ever each package is read from end to end;
 * after that its listing is remembered. Nothing when only what is known was
 * asked for and there is none.
 */
export async function askProject(
  api: Api,
  project: string,
  stock: readonly Stocked[],
  look: Look,
  progress?: (done: number, total: number) => void,
): Promise<Map<ObjectId, Share> | undefined> {
  const packages = stock.flatMap((product) => product.packages);
  const answers: (Imported | null)[] = [];
  for (let next = 0; next < packages.length; next += BATCH) {
    progress?.(next, packages.length);
    // The project itself is looked at once, by the first batch.
    const some = await api.unityImported(project, packages.slice(next, next + BATCH), next === 0 ? look : "known");
    if (!some) return undefined;
    answers.push(...some);
  }
  progress?.(packages.length, packages.length);
  return sharesOf(stock, answers);
}
