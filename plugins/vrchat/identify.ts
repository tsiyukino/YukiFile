/**
 * What a product is, read from the names inside it.
 *
 * Unpacking nothing: a Unity package lists where each asset goes, and shops
 * are consistent about it. `Assets/<shop>/<product>/<avatar>/…` names three of
 * the four things a person would otherwise type in. What the names do not say
 * is left empty; an avatar guessed wrong costs more than one filled in by
 * hand, because it is found again every time somebody asks what fits.
 *
 * # Where a name counts
 *
 * An avatar is named by the file a person picks to import, by a folder, or by
 * the model or prefab itself. A texture called `Mint.png` is a colour. The
 * tools a product brings along are not looked at: their folders name their
 * own test avatars.
 *
 * # Where a shop is named
 *
 * A shop is the folder directly under `Assets/` that most of the package sits
 * in, provided there is a product folder below it. `Assets/Raincoat/Textures/`
 * names a product and no shop.
 */

import { type Avatar, namedIn, withCompany } from "./roster.js";
import shelves from "./shelves.json";
import { readable, squeezed } from "./spelling.js";
import { categorySuggestedBy } from "./vrchat.js";

/** Everything the names of a product's files were found to be. */
export interface Evidence {
  /** Where the product is, from the library's root. */
  readonly path: string;
  /** Files as they sit on disk or in an archive, below the product. */
  readonly files: readonly string[];
  /** Where the assets of every package would go: `Assets/…`. */
  readonly assets: readonly string[];
}

export interface Identity {
  /** What there is a file for. */
  readonly avatars: readonly Avatar[];
  /** The avatar this product is, when it is a base rather than for one. */
  readonly base: Avatar | undefined;
  readonly vendor: string | undefined;
  readonly category: string | undefined;
}

/** The category bases are sorted into. */
const BASES = "Bases";

/** How much of a package has to sit under one folder for it to be the shop's. */
const MOST = 0.6;

const TOOLS = new Set(shelves.tools.map(squeezed));
const SHELVES = new Set(shelves.shelves.map(squeezed));

/** What a person picks to import. Its name says what it is for. */
const PACKAGED = /\.(?:unitypackage|zip|rar|7z)$/i;
/** What stands in a scene. */
const PLACED = /\.(?:prefab|fbx)$/i;

function stemOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Paths into the tools a product ships with. */
function isTool(asset: string): boolean {
  const [root, first] = asset.split("/");
  return root !== "Assets" || TOOLS.has(squeezed(first ?? ""));
}

/** Where a file on disk is in the project it was unpacked from, if it was. */
function unpacked(file: string): string | undefined {
  const parts = file.split("/");
  const at = parts.indexOf("Assets");
  return at === -1 ? undefined : parts.slice(at).join("/");
}

/** The names worth reading: strong ones, and a model's own. */
function namesIn(evidence: Evidence): { strong: Set<string>; placed: Set<string> } {
  const strong = new Set<string>();
  const placed = new Set<string>();
  const take = (path: string): void => {
    const parts = path.split("/");
    const name = parts.pop() ?? "";
    for (const folder of parts) if (!SHELVES.has(squeezed(folder))) strong.add(folder);
    if (PACKAGED.test(name)) strong.add(stemOf(name));
    else if (PLACED.test(name)) placed.add(stemOf(name));
  };
  const own = evidence.path.split("/").pop() ?? "";
  strong.add(PACKAGED.test(own) ? stemOf(own) : own);
  for (const file of evidence.files) {
    const asset = unpacked(file);
    if (asset === undefined || !isTool(asset)) take(file);
  }
  for (const asset of evidence.assets) if (!isTool(asset)) take(asset);
  return { strong, placed };
}

/** The avatars the names say, a doubtful one only beside a certain one. */
function avatarsIn(evidence: Evidence, roster: readonly Avatar[]): Avatar[] {
  const certain = new Set<Avatar>();
  const doubtful = new Set<Avatar>();
  const { strong, placed } = namesIn(evidence);
  for (const name of strong) for (const avatar of namedIn(readable(name), roster)) (avatar.common ? doubtful : certain).add(avatar);
  // `Hair_Mint.prefab` is a colour whoever it stands beside.
  for (const name of placed) for (const avatar of namedIn(readable(name), roster)) if (!avatar.common) certain.add(avatar);
  return [...withCompany(certain, doubtful)];
}

/** The shop, when the assets agree on one folder and it has a product in it. */
export function vendorFrom(evidence: Evidence, roster: readonly Avatar[]): string | undefined {
  const onDisk = evidence.files.flatMap((file) => unpacked(file) ?? []);
  const paths = [...evidence.assets, ...onDisk].filter((path) => !isTool(path)).map((path) => path.split("/"));
  const counts = new Map<string, number>();
  for (const [, first, ...below] of paths) {
    const hasProduct = below.length > 1 && !SHELVES.has(squeezed(below[0] ?? ""));
    if (first !== undefined && hasProduct) counts.set(first, (counts.get(first) ?? 0) + 1);
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  if (!most || most[1] < paths.length * MOST) return undefined;

  const vendor = most[0].replace(/^[[【(（]+|[\]】)）]+$/gu, "").trim();
  const name = squeezed(vendor);
  const product = squeezed(evidence.path.split("/").pop() ?? "");
  if (name === "" || SHELVES.has(name) || product.includes(name)) return undefined;
  // `Assets/Toffee/Hair/…` files a product under the avatar it fits.
  const isAvatar = roster.some((avatar) => avatar.spellings.some((spelling) => squeezed(spelling) === name));
  return isAvatar ? undefined : vendor;
}

/** The nearest folder above a product that is spelled like a category. */
export function categoryFrom(path: string): string | undefined {
  for (let at = path; at.includes("/"); at = at.slice(0, at.lastIndexOf("/"))) {
    const category = categorySuggestedBy(at);
    if (category) return category;
  }
  return undefined;
}

export function identify(evidence: Evidence, roster: readonly Avatar[], recorded?: string): Identity {
  const category = recorded ?? categoryFrom(evidence.path);
  const avatars = avatarsIn(evidence, roster);
  const vendor = vendorFrom(evidence, roster);
  if (category !== BASES) return { avatars, base: undefined, vendor, category };

  // A base is one avatar. Its own name says which when its files mention more.
  const inName = namedIn(readable(evidence.path.split("/").pop() ?? ""), roster);
  const candidates = inName.length > 0 ? inName : avatars;
  return { avatars: [], base: candidates.length === 1 ? candidates[0] : undefined, vendor, category };
}
