/**
 * Working out where things go when a pattern says it.
 *
 * `{category}/{vendor}/{title}` turns what the library knows about a thing
 * into where it belongs. This works the answers out and moves nothing: the
 * page shows them, and the core does exactly what was shown (`file.arrange`).
 *
 * # What a pattern leaves alone
 *
 * A file keeps its extension whatever the pattern says. A folder that holds
 * other things the library knows stays, because a category folder is a place
 * and not a thing to put in one. And a thing missing what the pattern asks
 * for stays, unless the person would rather skip that level.
 */

import type { Relocation } from "../plugin-host/commands.js";

/** One thing on the disk, and what is known about it. */
export interface Thing {
  /** The library's path. */
  readonly path: string;
  readonly kind: "file" | "folder";
  /** What each `{token}` stands for, where anything does. */
  readonly facts: Readonly<Record<string, string>>;
}

/** Why something stays where it is. */
export type Stays = { readonly path: string } & (
  | { readonly why: "missing"; readonly what: string }
  | { readonly why: "holds" }
  | { readonly why: "nameless" }
);

export interface Plan {
  readonly moves: readonly Relocation[];
  /** Already where the pattern puts them. */
  readonly settled: number;
  readonly stays: readonly Stays[];
}

/** What is on the disk that a plan has to go around. */
export interface Disk {
  /** Every path there is, as the disk spells them. */
  readonly paths: readonly string[];
  /** Paths the library holds something at. */
  readonly recorded: readonly string[];
}

type Part = { readonly text: string } | { readonly token: string; readonly pad: number };

/** A pattern in pieces: folder levels, each of words and `{tokens}`. */
export function partsOf(pattern: string): Part[][] {
  return pattern
    .split("/")
    .map((level) =>
      level
        .split(/(\{[^{}]*\})/)
        .filter((piece) => piece !== "")
        .map((piece) => {
          const token = /^\{([^{}:]*)(?::(\d+))?\}$/.exec(piece);
          return token ? { token: (token[1] ?? "").trim(), pad: Number(token[2] ?? 0) } : { text: piece };
        }),
    );
}

/** The tokens a pattern asks for that nothing can answer. */
export function unknownIn(pattern: string, known: readonly string[]): string[] {
  const asked = partsOf(pattern).flatMap((level) => level.flatMap((part) => ("token" in part ? [part.token] : [])));
  return [...new Set(asked)].filter((token) => !known.includes(token) && token !== COUNTER && token !== FILE);
}

/** The number of a thing among those being moved. */
export const COUNTER = "n";
/** What the file is called now, without its extension. */
export const FILE = "file";

/** Characters Windows refuses in a name, as the wide ones that look the same. */
const WIDE: Readonly<Record<string, string>> = {
  "<": "＜",
  ">": "＞",
  ":": "：",
  '"': "＂",
  "/": "／",
  "\\": "＼",
  "|": "｜",
  "?": "？",
  "*": "＊",
};

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/** The most characters of one name. A path has its own limit, and three of these fit in it. */
const LONGEST = 80;

/** Words as something a file can be called, near enough to read the same. */
export function asName(words: string): string {
  const name = [...words.replace(/[<>:"/\\|?*]/g, (held) => WIDE[held] ?? "_").replace(/[\u0000-\u001f\u007f]/g, " ")]
    .slice(0, LONGEST)
    .join("")
    .replace(/\s+/g, " ")
    .replace(/^\s+|[\s.]+$/g, "");
  return RESERVED.test(name) ? `_${name}` : name;
}

/** A path in its three pieces. A folder has no extension: `Dress v1.2` is all name. */
export function split(path: string, kind: "file" | "folder"): { folder: string; stem: string; extension: string } {
  const at = path.lastIndexOf("/");
  const [folder, name] = at < 0 ? ["", path] : [path.slice(0, at), path.slice(at + 1)];
  const dot = kind === "file" ? name.lastIndexOf(".") : -1;
  // `pack v1.2 final` ends in no extension either.
  const real = dot > 0 && /^\.[^\s.]{1,14}$/.test(name.slice(dot));
  return { folder, stem: real ? name.slice(0, dot) : name, extension: real ? name.slice(dot) : "" };
}

const join = (folder: string, name: string): string => (folder === "" ? name : `${folder}/${name}`);
const fold = (path: string): string => path.toLowerCase();

/** Every folder a path is in, folded. */
function above(path: string): string[] {
  const parts = fold(path).split("/");
  return parts.slice(1).map((_, n) => parts.slice(0, n + 1).join("/"));
}

/**
 * Gives out names nothing else has, `Dress (2)` when `Dress` is taken.
 *
 * What is about to leave its place does not hold it. What stays does.
 */
class Names {
  private readonly held: Set<string>;

  constructor(disk: Disk, leaving: Iterable<string>) {
    this.held = new Set(disk.paths.map(fold));
    for (const path of leaving) this.held.delete(fold(path));
  }

  give(folder: string, stem: string, extension: string, own: string): string {
    for (let n = 1; ; n += 1) {
      const path = join(folder, `${stem}${n === 1 ? "" : ` (${n})`}${extension}`);
      if (path === own || !this.held.has(fold(path))) {
        this.held.add(fold(path));
        return path;
      }
    }
  }
}

/** Fill one level in, or say what it was missing. */
function filled(level: readonly Part[], facts: Readonly<Record<string, string>>, n: number): { text: string; missing?: string } {
  let missing: string | undefined;
  const text = level
    .map((part) => {
      if ("text" in part) return part.text;
      if (part.token === COUNTER) return String(n).padStart(part.pad, "0");
      const value = facts[part.token]?.trim() ?? "";
      if (value === "") missing ??= part.token;
      return value;
    })
    .join("");
  return missing === undefined ? { text } : { text, missing };
}

/** Where the pattern puts each thing. */
export function arrange(
  things: readonly Thing[],
  pattern: string,
  disk: Disk,
  { skipMissing = false }: { readonly skipMissing?: boolean } = {},
): Plan {
  // `{category}/` says which folder and leaves the name alone.
  const levels = partsOf(pattern.trim().replace(/^\/+/, ""));
  const named = (levels[levels.length - 1]?.length ?? 0) > 0;
  const folders = levels.slice(0, -1).filter((level) => level.length > 0);
  const last = named ? (levels[levels.length - 1] ?? []) : [{ token: FILE, pad: 0 }];

  const holders = new Set(disk.recorded.flatMap(above));
  const stays: Stays[] = [];
  const wanted: Array<{ thing: Thing; folder: string; stem: string; extension: string }> = [];
  let n = 0;
  for (const thing of things) {
    if (thing.kind === "folder" && holders.has(fold(thing.path))) {
      stays.push({ path: thing.path, why: "holds" });
      continue;
    }
    n += 1;
    const { stem, extension } = split(thing.path, thing.kind);
    const facts = { ...thing.facts, [FILE]: stem };
    const above = folders.map((level) => filled(level, facts, n));
    const name = filled(last, facts, n);
    const missing = name.missing ?? (skipMissing ? undefined : above.find((level) => level.missing !== undefined)?.missing);
    if (missing !== undefined) {
      stays.push({ path: thing.path, why: "missing", what: missing });
      continue;
    }
    const folder = above
      .filter((level) => level.missing === undefined)
      .map((level) => asName(level.text))
      .filter((level) => level !== "")
      .join("/");
    if (asName(name.text) === "") stays.push({ path: thing.path, why: "nameless" });
    else wanted.push({ thing, folder, stem: asName(name.text), extension });
  }

  const goes = wanted.filter(({ thing, folder, stem, extension }) => join(folder, stem + extension) !== thing.path);
  const names = new Names(disk, goes.map(({ thing }) => thing.path));
  const placed = goes.map(({ thing, folder, stem, extension }) => ({
    from: thing.path,
    to: names.give(folder, stem, extension, thing.path),
  }));
  const moves = placed.filter(({ from, to }) => from !== to);
  return { moves, settled: wanted.length - moves.length, stays };
}

/** How several things are renamed at once. */
export type Renaming =
  | { readonly by: "pattern"; readonly pattern: string; readonly from: number }
  | { readonly by: "replacing"; readonly find: string; readonly replace: string; readonly regex: boolean };

/** A search as typed, or what is wrong with it. */
export function searchFor(find: string, regex: boolean): RegExp | string {
  try {
    return new RegExp(regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), regex ? "gu" : "giu");
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Replaces what was found, or leaves a name alone when nothing can be. */
function replacer(find: string, replace: string, regex: boolean): (stem: string) => string {
  const search = find === "" ? "" : searchFor(find, regex);
  if (typeof search === "string") return (stem) => stem;
  // `$1` means something only to somebody who asked for an expression.
  return regex ? (stem) => stem.replace(search, replace) : (stem) => stem.replace(search, () => replace);
}

/** Give each thing a new name where it is. */
export function rename(things: readonly Thing[], how: Renaming, disk: Disk): Plan {
  const level = how.by === "pattern" ? partsOf(how.pattern.replaceAll("/", "／"))[0] ?? [] : [];
  const replaced = how.by === "replacing" ? replacer(how.find, how.replace, how.regex) : (stem: string) => stem;
  const stays: Stays[] = [];

  const wanted = things.map((thing, n) => {
    const { folder, stem, extension } = split(thing.path, thing.kind);
    if (how.by === "replacing") {
      return { thing, folder, extension, text: replaced(stem) };
    }
    const { text, missing } = filled(level, { ...thing.facts, [FILE]: stem }, how.from + n);
    if (missing !== undefined) stays.push({ path: thing.path, why: "missing", what: missing });
    return { thing, folder, extension, text: missing === undefined ? text : undefined };
  });

  const goes = wanted.flatMap(({ thing, folder, extension, text }) => {
    if (text === undefined) return [];
    const stem = asName(text);
    if (stem === "") {
      stays.push({ path: thing.path, why: "nameless" });
      return [];
    }
    return join(folder, stem + extension) === thing.path ? [] : [{ thing, folder, stem, extension }];
  });
  const names = new Names(disk, goes.map(({ thing }) => thing.path));
  const moved = new Map(
    goes.map(({ thing, folder, stem, extension }) => [thing.path, names.give(folder, stem, extension, thing.path)] as const),
  );

  // A thing in a folder that is renamed too ends up in the new one.
  const placed = (path: string): string => {
    const own = moved.get(path) ?? path;
    const { folder } = split(path, "folder");
    return folder === "" ? own : join(placed(folder), split(own, "folder").stem);
  };
  const moves = [...moved.keys()].flatMap((from) => (moved.get(from) === from ? [] : [{ from, to: placed(from) }]));
  return { moves, settled: things.length - moves.length - stays.length, stays };
}
