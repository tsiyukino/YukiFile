import { describe, expect, test, vi } from "vitest";

import type { Api } from "../plugin-host/commands.js";
import { gather } from "./plugins.js";
import { describe as inWords } from "./problem.js";

/** An api answering only what `gather` asks for. */
function fakeApi(over: Partial<Api> = {}): Api {
  return {
    pluginList: async () => [],
    mountOrder: async () => [],
    objectQuery: async () => ({ ids: [], total: 0 }),
    changesPending: async () => [],
    objectFlat: async (id: string) => ({
      id,
      shared: {},
      regions: [],
      skipped: [],
      carries: [],
      locations: [],
    }),
    ...over,
  } as Api;
}

describe("gathering what the page needs", () => {
  test("an empty library yields no object rather than an error", () => {
    // A fresh library before its first scan. Treating that as a failure would
    // put an error on the screen somebody sees the moment they install.
    return expect(gather(fakeApi())).resolves.toMatchObject({
      total: 0,
    });
  });

  test("no object is fetched; the grid draws its own", async () => {
    // The grid pages through summaries itself. Fetching the first object here
    // too would read it twice on every change of generation.
    const objectFlat = vi.fn();

    const context = await gather(
      fakeApi({ objectQuery: async () => ({ ids: ["42"], total: 7 }), objectFlat }),
    );

    expect(objectFlat).not.toHaveBeenCalled();
    expect(context.total).toBe(7);
  });

  test("only one object is asked for, across the whole library", async () => {
    // The shell wants the total, which comes with any page. Fetching the
    // whole library for it is the shape that stops working on somebody
    // else's 1518 objects. An empty filter counts every object, not only
    // the top of the tree.
    const objectQuery = vi.fn(async () => ({ ids: ["1"], total: 1500 }));

    const context = await gather(fakeApi({ objectQuery }));

    expect(objectQuery).toHaveBeenCalledWith({}, "oldest", 0, 1);
    expect(context.total).toBe(1500);
  });

  test("a plugin whose module will not load does not stop the rest", async () => {
    // loadAll reports failures rather than throwing, and this is the call
    // site that would swallow that if it awaited wrongly.
    const context = await gather(
      fakeApi({
        pluginList: async () => [
          { id: "good.plugin", contributes: { properties: ["a"], panels: { a: "./nope" } } },
          { id: "quiet.plugin" },
        ],
      }),
    );

    expect(context.plugins).toHaveLength(2);
    expect(context.loaded).toHaveLength(2);
    expect(context.loaded[0]?.failures).toHaveLength(1);
  });

  test("how many sets are waiting rides along", async () => {
    // The pane's label says "Review (2)" so a scan that left something to
    // decide is noticed without opening the pane.
    const context = await gather(
      fakeApi({
        changesPending: async () => [
          { id: 1, label: "a", created: 0, additions: 0, modifications: 1, accepted: 0 },
          { id: 2, label: "b", created: 0, additions: 1, modifications: 0, accepted: 1 },
        ],
      }),
    );

    expect(context.pending).toBe(2);
  });

  test("mount order is carried through unchanged", async () => {
    // Slot ordering is mount order. Re-sorting it here would be a second
    // answer to a question the library already settled.
    const mounts = [
      { namespace: "gumroad", instance: 1 },
      { namespace: "booth", instance: 1 },
    ];

    const context = await gather(fakeApi({ mountOrder: async () => mounts }));

    expect(context.mounts).toEqual(mounts);
  });
});

describe("saying what went wrong", () => {
  test("a refusal from the core keeps its tag", () => {
    expect(inWords({ kind: "outside_library" })).toContain("outside_library");
  });

  test("a taken path names the path", () => {
    // The one refusal a person adding an object can act on: open the object
    // that has it. The tag alone gives them nothing to open.
    expect(inWords({ kind: "path_taken", detail: "Clothing/outfit.zip" })).toBe(
      "Another object already sits at Clothing/outfit.zip",
    );
  });

  test("a vanished path says it is gone", () => {
    expect(inWords({ kind: "not_found", detail: "a.txt" })).toContain("a.txt");
  });

  test("an ordinary error keeps its message", () => {
    expect(inWords(new Error("the bridge is on fire"))).toBe("the bridge is on fire");
  });

  test("something thrown that is neither still reads as words", () => {
    expect(inWords("just a string")).toBe("just a string");
  });
});

describe("reloading after a scan", () => {
  test("gather is called again for a new generation", async () => {
    // Clearing the context alone left a spinner nothing would replace: the
    // effect ran once, had no reason to run again, and "reload" meant "show
    // the loading state forever". This is the property that was missing.
    const objectQuery = vi.fn(async () => ({ ids: [], total: 0 }));
    const api = fakeApi({ objectQuery });

    await gather(api);
    await gather(api);

    expect(objectQuery).toHaveBeenCalledTimes(2);
  });

  test("a second gather sees what the first did not", async () => {
    // A scan is the thing that happens between the two, so the second call
    // has to read the library again rather than reuse an answer.
    let scanned = false;
    const api = fakeApi({
      objectQuery: async () => (scanned ? { ids: ["1"], total: 441 } : { ids: [], total: 0 }),
    });

    expect((await gather(api)).total).toBe(0);
    scanned = true;
    expect((await gather(api)).total).toBe(441);
  });
});
