import { describe, expect, test } from "vitest";

import { arrange, asName, rename, searchFor, split, unknownIn, type Disk, type Thing } from "./pattern.js";

const zip = (path: string, facts: Record<string, string> = {}): Thing => ({ path, kind: "file", facts });
const folder = (path: string, facts: Record<string, string> = {}): Thing => ({ path, kind: "folder", facts });

/** A disk holding these things, and nothing else unless said. */
const disk = (things: readonly Thing[], others: readonly string[] = []): Disk => ({
  paths: [...things.map((thing) => thing.path), ...others],
  recorded: things.map((thing) => thing.path),
});

function arranged(things: readonly Thing[], pattern: string, options = {}, others: readonly string[] = []) {
  const plan = arrange(things, pattern, disk(things, others), options);
  return { ...plan, to: plan.moves.map((move) => move.to) };
}

describe("arranging", () => {
  const dress = { category: "Clothing", vendor: "Moth", title: "Night Dress" };

  test("a pattern puts a product and its zip side by side, extension kept", () => {
    const { to } = arranged([folder("in/ND_v1.2", dress), zip("ND_v1.2.zip", dress)], "{category}/{vendor}/{title}");
    expect(to).toEqual(["Clothing/Moth/Night Dress", "Clothing/Moth/Night Dress.zip"]);
  });

  test("a pattern that ends in a slash keeps the name", () => {
    expect(arranged([folder("ND_v1.2", dress)], "{category}/").to).toEqual(["Clothing/ND_v1.2"]);
  });

  test("what is missing leaves a thing where it is, or skips the level", () => {
    const things = [zip("a.zip", { category: "Hair", title: "A" })];
    expect(arranged(things, "{category}/{vendor}/{title}")).toMatchObject({
      moves: [],
      stays: [{ path: "a.zip", why: "missing", what: "vendor" }],
    });
    expect(arranged(things, "{category}/{vendor}/{title}", { skipMissing: true }).to).toEqual(["Hair/A.zip"]);
    // A name is not a level to skip.
    expect(arranged([zip("a.zip")], "{title}", { skipMissing: true }).stays).toHaveLength(1);
  });

  test("a folder that holds other things is a place, not a thing", () => {
    const things = [folder("Hats", { title: "Hats" }), zip("Hats/cap.zip", { title: "Cap" })];
    const plan = arranged(things, "All/{title}");
    expect(plan.to).toEqual(["All/Cap.zip"]);
    expect(plan.stays).toEqual([{ path: "Hats", why: "holds" }]);
  });

  test("two of one name are numbered, around what is there already", () => {
    const things = [zip("1.zip", { title: "Cap" }), zip("2.zip", { title: "cap" })];
    expect(arranged(things, "Hats/{title}", {}, ["Hats/CAP.zip"]).to).toEqual(["Hats/Cap (2).zip", "Hats/cap (3).zip"]);
  });

  test("arranging twice changes nothing the second time", () => {
    const before = [zip("1.zip", { title: "Cap" }), zip("2.zip", { title: "Cap" })];
    const { to } = arranged(before, "Hats/{title}");
    const after = [...to].reverse().map((path) => zip(path, { title: "Cap" }));
    expect(arranged(after, "Hats/{title}")).toMatchObject({ moves: [], settled: 2 });
  });

  test("a name about to be given up can be taken", () => {
    const things = [zip("a.zip", { title: "b" }), zip("b.zip", { title: "a" })];
    expect(arranged(things, "{title}").moves).toEqual([
      { from: "a.zip", to: "b.zip" },
      { from: "b.zip", to: "a.zip" },
    ]);
  });
});

describe("names", () => {
  test("what a file cannot be called is written so that it reads the same", () => {
    expect(asName("【3D】A/B: what?")).toBe("【3D】A／B： what？");
    expect(asName("  dots...  ")).toBe("dots");
    expect(asName("con")).toBe("_con");
    expect([...asName("😀".repeat(200))]).toHaveLength(80);
  });

  test("a version is not an extension", () => {
    expect(split("x/pack v1.2 final", "file")).toEqual({ folder: "x", stem: "pack v1.2 final", extension: "" });
    expect(split("Dress v1.2", "folder").extension).toBe("");
    expect(split(".hidden", "file").extension).toBe("");
    expect(split("a.b.zip", "file")).toEqual({ folder: "", stem: "a.b", extension: ".zip" });
  });

  test("a token nobody knows is named", () => {
    expect(unknownIn("{category}/{color}/{n:3} {file} {color}", ["category"])).toEqual(["color"]);
  });
});

describe("renaming several", () => {
  const files = [zip("in/a_v1.zip"), zip("in/b_v1.zip")];

  test("a pattern numbers them where they are", () => {
    const plan = rename(files, { by: "pattern", pattern: "{n:3} {file}", from: 9 }, disk(files));
    expect(plan.moves.map((move) => move.to)).toEqual(["in/009 a_v1.zip", "in/010 b_v1.zip"]);
  });

  test("replacing touches the name and never the extension or the folder", () => {
    const things = [zip("v1/pack_v1.zip"), zip("v1/other.v1")];
    const how = { by: "replacing", find: "V1", replace: "$1", regex: false } as const;
    expect(rename(things, how, disk(things)).moves).toEqual([{ from: "v1/pack_v1.zip", to: "v1/pack_$1.zip" }]);
  });

  test("an expression can keep parts of what it found, and a broken one says so", () => {
    const how = { by: "replacing", find: String.raw`(\w)_v(\d)`, replace: "$1 ($2)", regex: true } as const;
    expect(rename(files, how, disk(files)).moves[0]?.to).toBe("in/a (1).zip");
    expect(typeof searchFor("(", true)).toBe("string");
    expect(rename(files, { ...how, find: "(" }, disk(files)).moves).toEqual([]);
  });

  test("a thing inside a renamed folder follows it", () => {
    const things = [folder("old"), zip("old/a.zip")];
    const how = { by: "pattern", pattern: "new {file}", from: 1 } as const;
    expect(rename(things, how, disk(things)).moves).toEqual([
      { from: "old", to: "new old" },
      { from: "old/a.zip", to: "new old/new a.zip" },
    ]);
  });
});
