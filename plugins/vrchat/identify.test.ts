import { describe, expect, test } from "vitest";

import { type Evidence, categoryFrom, identify, vendorFrom } from "./identify.js";
import { rosterFrom, termsFor } from "./roster.js";

const terms = [
  { id: "mirelle", label: "Mirelle", aliases: ["ミレル"], uses: 3 },
  { id: "toffee", label: "Toffee", aliases: [], uses: 1 },
];
const known = [
  { label: "Hinagiku", aliases: ["雛菊"] },
  { label: "Peach", aliases: ["ピーチ"], common: true },
  // The library has this one under its Japanese name already.
  { label: "Mirell", aliases: ["ミレル"] },
];
const roster = rosterFrom(terms, known);

const evidence = (over: Partial<Evidence>): Evidence => ({ path: "Clothing/Lantern", files: [], assets: [], ...over });
const ids = (over: Partial<Evidence>): string[] => identify(evidence(over), roster).avatars.map((avatar) => avatar.id);

describe("the names to look for", () => {
  test("the library's own win, under any shared spelling", () => {
    expect(roster.map((avatar) => [avatar.id, avatar.isNew])).toEqual([
      ["mirelle", false],
      ["toffee", false],
      ["hinagiku", true],
      ["peach", true],
    ]);
    // The public spelling still finds it, and is not added to the library.
    expect(ids({ files: ["Lantern_Mirell.unitypackage"] })).toEqual(["mirelle"]);
    expect(termsFor(roster).map((term) => term.id)).toEqual(["hinagiku", "peach"]);
  });
});

describe("which avatars a product is for", () => {
  test("named by packages, folders, models and prefabs", () => {
    expect(
      ids({
        files: ["Lantern_Toffee.unitypackage", "ミレル用/readme.txt"],
        assets: ["Assets/Umbel/Lantern/Hinagiku/Lantern.prefab"],
      }).sort(),
    ).toEqual(["hinagiku", "mirelle", "toffee"]);
    expect(ids({ assets: ["Assets/Umbel/Lantern/Prefab/Lantern_Toffee.prefab"] })).toEqual(["toffee"]);
  });

  test("named by the product itself", () => {
    expect(ids({ path: "Hair/Ribbon for Toffee.zip" })).toEqual(["toffee"]);
  });

  test("not by a texture, nor by a tool the product ships with", () => {
    expect(ids({ assets: ["Assets/Umbel/Lantern/Textures/toffee.png"] })).toEqual([]);
    expect(ids({ assets: ["Assets/lilToon/Samples/Toffee/a.prefab", "Packages/nadena.dev/Mirelle/a.prefab"] })).toEqual([]);
    expect(ids({ files: ["Project/Assets/VRCSDK/Toffee/a.prefab"] })).toEqual([]);
  });

  test("an ordinary word only beside an avatar that is certain", () => {
    expect(ids({ files: ["Lantern_Peach.unitypackage"] })).toEqual([]);
    expect(ids({ files: ["Lantern_Peach.unitypackage", "Lantern_Toffee.unitypackage"] })).toEqual(["toffee", "peach"]);
    // A prefab per colour is no package per avatar.
    expect(ids({ files: ["Lantern_Toffee.unitypackage"], assets: ["Assets/U/L/Lantern_Peach.prefab"] })).toEqual(["toffee"]);
  });
});

describe("a base", () => {
  const at = (path: string, files: string[]) => identify({ path, files, assets: [] }, roster);

  test("is the avatar it is named after, and is not said to fit any", () => {
    const { base, avatars } = at("Bases/Mirelle ver1.2", ["Assets/Atelier/Mirelle.fbx", "Assets/Atelier/Toffee.fbx"]);
    expect(base?.id).toBe("mirelle");
    expect(avatars).toEqual([]);
  });

  test("is left alone when its files name several", () => {
    expect(at("Bases/bundle", ["Mirelle.unitypackage", "Toffee.unitypackage"]).base).toBeUndefined();
  });
});

describe("who made it", () => {
  const vendor = (assets: string[], path = "Clothing/Lantern"): string | undefined => vendorFrom(evidence({ assets, path }), roster);

  test("the folder most assets are in, when a product is below it", () => {
    expect(vendor(["Assets/Studio Umbel/Lantern/a.fbx", "Assets/Studio Umbel/Lantern/b.png", "Assets/lilToon/x/y.shader"])).toBe("Studio Umbel");
    expect(vendor(["Assets/[Studio Umbel]/Lantern/a.fbx"])).toBe("Studio Umbel");
  });

  test("not a product, an avatar, a shelf, or a folder only some of it is in", () => {
    expect(vendor(["Assets/Lantern/Outer/a.fbx"])).toBeUndefined();
    expect(vendor(["Assets/Raincoat/Textures/a.png"])).toBeUndefined();
    expect(vendor(["Assets/Toffee/Lantern/a.fbx"])).toBeUndefined();
    expect(vendor(["Assets/Prefabs/Lantern/a.fbx"])).toBeUndefined();
    expect(vendor(["Assets/A/P/a.fbx", "Assets/B/P/a.fbx"])).toBeUndefined();
    expect(vendor([])).toBeUndefined();
  });
});

describe("what kind of thing it is", () => {
  test("the nearest folder above it spelled like a category", () => {
    expect(categoryFrom("NSFW/clothing/x")).toBe("Clothing");
    expect(categoryFrom("Hair/Kumori/x")).toBe("Hair");
    expect(categoryFrom("Stuff/x")).toBeUndefined();
  });

  test("a category a person gave decides instead", () => {
    expect(identify(evidence({ path: "Clothing/Mirelle" }), roster, "Bases").base?.id).toBe("mirelle");
  });
});
