import { describe, expect, test, vi } from "vitest";

import type { Api, Edge, FlatObject } from "../../src/plugin-host/commands.js";
import { runObjectAction } from "./actions.js";
import { runLibraryAction } from "./action.js";
import { identifyObjects, isLacking } from "./identifying.js";
import type { PressedApi } from "../../src/plugin-host/press.js";

function outfit(id: string, over: Partial<FlatObject> = {}): FlatObject {
  return {
    id,
    shared: {},
    regions: [],
    skipped: [],
    carries: ["vrchat#1"],
    locations: [{ path: `Clothing/${id}`, kind: "folder", size: null }],
    ...over,
  };
}

/** A library whose every product is one package for Toffee by Studio Umbel. */
function world(objects: readonly FlatObject[], edges: Readonly<Record<string, readonly Edge[]>> = {}) {
  const documents: { terms: unknown[]; objects: { paths: string[]; values: Record<string, string>; edges: unknown[] }[] }[] = [];
  const api = {
    termDetails: async () => [{ id: "toffee", label: "Toffee", aliases: [], uses: 0 }],
    objectFlat: async (id: string) => objects.find((object) => object.id === id),
    objectEdges: async (id: string) => edges[id] ?? [],
    objectQuery: async () => ({ ids: objects.map((object) => object.id), total: objects.length }),
    fsWalk: async () => [{ path: "Set_Toffee.unitypackage", kind: "file", size: 5, mtime: null }],
    archiveList: async () => [],
    unitypackageList: vi.fn(async () => [{ guid: "g", path: "Assets/Studio Umbel/Set/a.fbx", size: 1, has_preview: false }]),
    importPropose: async (_label: string, document: string) => {
      documents.push(JSON.parse(document));
      return { written: 1, unchanged: 0, objects_created: 0, terms: 0, edges: 1, pending: null };
    },
  };
  return { api: api as unknown as Api & PressedApi, documents };
}

const forToffee: Edge = { kind: "owned", target: "term", vocab: "avatar", term: "toffee" };

describe("reading products", () => {
  test("proposes the avatar, the shop and the category", async () => {
    const { api, documents } = world([outfit("a")]);
    const done = await identifyObjects(api, ["a"]);

    expect(done).toEqual({ read: 1, named: 1, unreadable: [] });
    expect(documents[0]?.objects[0]).toMatchObject({
      paths: ["Clothing/a"],
      values: { "vrchat#1/vendor": "Studio Umbel", "vrchat#1/category": "Clothing" },
      edges: [{ kind: "owned", term: "avatar:toffee" }],
    });
  });

  test("leaves what a person or a shop already said", async () => {
    const known = outfit("a", {
      shared: { vendor: [{ value: "Umbel", from: "booth#1" }] },
      regions: [{ property: "vrchat", instance: 1, fields: { category: "Hair" } }],
    });
    const { api, documents } = world([known], { a: [forToffee] });

    expect((await identifyObjects(api, ["a"])).named).toBe(0);
    expect(documents).toEqual([]);
  });

  test("a package that will not open is reported, and its name still counts", async () => {
    const { api, documents } = world([outfit("a")]);
    vi.mocked(api.unitypackageList).mockRejectedValue({ kind: "unreadable" });
    const done = await identifyObjects(api, ["a"]);

    expect(done.unreadable).toEqual(["Clothing/a/Set_Toffee.unitypackage"]);
    expect(documents[0]?.objects[0]?.edges).toEqual([{ kind: "owned", term: "avatar:toffee" }]);
  });

  test("writes as it goes, so a run that stops keeps what it did", async () => {
    const many = Array.from({ length: 45 }, (_, index) => outfit(`p${index}`));
    const { api, documents } = world(many);
    await identifyObjects(api, many.map((object) => object.id));
    expect(documents.map((document) => document.objects.length)).toEqual([20, 20, 5]);
  });
});

describe("the actions", () => {
  const complete = outfit("done", {
    shared: { vendor: [{ value: "Umbel", from: null }] },
    regions: [{ property: "vrchat", instance: 1, fields: { category: "Hair" } }],
  });

  test("identify products reads only what still lacks something", async () => {
    expect(isLacking(complete, [forToffee])).toBe(false);
    expect(isLacking(complete, [])).toBe(true);

    const { api, documents } = world([complete, outfit("new")], { done: [forToffee] });
    const result = await runLibraryAction({ api, action: "identify products" });
    expect(result).toEqual({ summary: "1 of 1 products identified from their files", changed: true });
    expect(documents[0]?.objects.map((object) => object.paths[0])).toEqual(["Clothing/new"]);
  });

  test("identify on one object says whether its files had anything new", async () => {
    const press = { action: "identify", property: "vrchat", instance: 1 };
    const fresh = world([outfit("a")]);
    expect(await runObjectAction({ ...press, api: fresh.api, objectId: "a" })).toEqual({ summary: "Filled in from its files", changed: true });
    const known = world([complete], { done: [forToffee] });
    expect(await runObjectAction({ ...press, api: known.api, objectId: "done" })).toEqual({ summary: "Its files say nothing new", changed: false });
  });
});
