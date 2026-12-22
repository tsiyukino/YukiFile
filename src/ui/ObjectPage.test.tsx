import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, AppApi, FlatObject } from "../plugin-host/commands.js";
import type { Loaded } from "../plugin-host/loader.js";
import type { Mount } from "../plugin-host/slots.js";
import type { Manifest } from "../plugin-host/types.js";
import { ObjectPage } from "./ObjectPage.js";
import { instanceCounts, panelsIn, pathsSaidBy } from "./regions.js";
import { fallbackTitle, sizeSuffix } from "./words.js";

/** An api that answers nothing; these tests never let a panel call one. */
const api = {} as Api;

function flat(over: Partial<FlatObject> = {}): FlatObject {
  const base: FlatObject = {
    id: "1",
    shared: {},
    regions: [],
    skipped: [],
    carries: [],
    locations: [],
    ...over,
  };

  // The bridge derives `carries` from what the object holds, so a fixture
  // that names regions without naming them again as carried would be testing
  // a state the real thing never produces.
  if (base.regions.length > 0 && base.carries.length === 0) {
    return {
      ...base,
      carries: base.regions.map((r) => `${r.property}#${r.instance}`),
    };
  }
  return base;
}

function loadedWith(id: string, specifier: string, module: unknown): Loaded {
  return {
    manifest: { id },
    modules: new Map([[specifier, module]]),
    failures: [],
  };
}

const boothManifest: Manifest = {
  id: "shop.booth",
  contributes: { properties: ["booth"], panels: { booth: "./panel" } },
};

const boothMount: Mount[] = [{ namespace: "booth", instance: 1 }];

describe("an object with nothing", () => {
  test("still draws a page rather than failing", () => {
    render(
      <ObjectPage api={api} object={flat()} plugins={[]} loaded={[]} mounts={[]} />,
    );

    expect(screen.getByText("Nothing recorded yet")).toBeDefined();
  });

  test("an object with no title says so without treating it as an error", () => {
    // A scan finds files before anybody names them. That is the normal state
    // of a fresh library, not a problem to flag.
    render(
      <ObjectPage
        api={api}
        object={flat({ shared: { note: [{ value: "bought the fullset", from: null }] } })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.getByText("Untitled")).toBeDefined();
    expect(screen.queryByText("Nothing recorded yet")).toBeNull();
  });

  test("nothing loaded yet shows that it is loading", () => {
    render(
      <ObjectPage api={api} object={undefined} plugins={[]} loaded={[]} mounts={[]} />,
    );

    expect(screen.getByLabelText("Loading the object")).toBeDefined();
  });
});

describe("shared fields", () => {
  test("one source is shown plainly", () => {
    render(
      <ObjectPage
        api={api}
        object={flat({ shared: { title: [{ value: "BY LANTERN", from: null }] } })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.getByText("BY LANTERN")).toBeDefined();
  });

  test("several sources all reach the page, attributed", () => {
    // A product on two shops has three titles and all three are true. The
    // architecture says reading returns sources rather than a winner; if the
    // page showed only the first, the model would be invisible exactly where
    // somebody needs it.
    render(
      <ObjectPage
        api={api}
        object={flat({
          shared: {
            title: [
              { value: "mine", from: null },
              { value: "from booth", from: "booth#1" },
              { value: "from gumroad", from: "gumroad#1" },
            ],
          },
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.getByText("and 2 other sources")).toBeDefined();
    expect(screen.getByText("from booth")).toBeDefined();
    expect(screen.getByText("booth#1")).toBeDefined();
    expect(screen.getByText("entered here")).toBeDefined();
  });
});

describe("regions", () => {
  test("a region shows the fields its plugin keeps to itself", () => {
    render(
      <ObjectPage
        api={api}
        object={flat({
          regions: [
            { property: "booth", instance: 1, fields: { item_id: "9000001" } },
          ],
        })}
        plugins={[]}
        loaded={[]}
        mounts={boothMount}
      />,
    );

    // A row: the name and the value side by side.
    const row = screen.getByText("9000001").closest(".yk-field");
    expect(row?.textContent).toContain("Item id");
  });

  test("regions are drawn in the order the object gives them", () => {
    // Which is mount order: the bridge sorts before it serialises, and the
    // page does not re-derive an order somebody already decided.
    render(
      <ObjectPage
        api={api}
        object={flat({
          regions: [
            { property: "booth", instance: 1, fields: {} },
            { property: "gumroad", instance: 1, fields: {} },
          ],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(["Booth", "Gumroad"]);
  });

  test("one instance is named without a number", () => {
    render(
      <ObjectPage
        api={api}
        object={flat({ regions: [{ property: "booth", instance: 1, fields: {} }] })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Booth");
  });

  test("two instances of one property are both numbered", () => {
    // Numbering one and not the other would be worse than numbering neither:
    // the reader cannot tell which listing "booth" refers to.
    render(
      <ObjectPage
        api={api}
        object={flat({
          regions: [
            { property: "booth", instance: 1, fields: {} },
            { property: "booth", instance: 2, fields: {} },
          ],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(["Booth #1", "Booth #2"]);
  });
});

describe("panels", () => {
  test("a plugin's panel renders inside its property's region", () => {
    function Panel(): React.JSX.Element {
      return <span>the booth panel</span>;
    }

    render(
      <ObjectPage
        api={api}
        object={flat({ regions: [{ property: "booth", instance: 1, fields: {} }] })}
        plugins={[boothManifest]}
        loaded={[loadedWith("shop.booth", "./panel", { default: Panel })]}
        mounts={boothMount}
      />,
    );

    expect(screen.getByText("the booth panel")).toBeDefined();
  });

  test("a panel is told which instance it is drawing", () => {
    // An object with two Booth listings gets two panels, and each has to know
    // which one it is showing or both render the same thing.
    function Panel({ instance }: { instance: number }): React.JSX.Element {
      return <span>listing {instance}</span>;
    }

    render(
      <ObjectPage
        api={api}
        object={flat({
          regions: [
            { property: "booth", instance: 1, fields: {} },
            { property: "booth", instance: 2, fields: {} },
          ],
        })}
        plugins={[boothManifest]}
        loaded={[loadedWith("shop.booth", "./panel", { default: Panel })]}
        mounts={[
          { namespace: "booth", instance: 1 },
          { namespace: "booth", instance: 2 },
        ]}
      />,
    );

    expect(screen.getByText("listing 1")).toBeDefined();
    expect(screen.getByText("listing 2")).toBeDefined();
  });

  test("a module that failed to load leaves the rest of the page standing", () => {
    // The whole point of loader.ts reporting failures rather than throwing.
    // Until this test, nothing consumed that decision.
    render(
      <ObjectPage
        api={api}
        object={flat({
          shared: { title: [{ value: "still here", from: null }] },
          regions: [{ property: "booth", instance: 1, fields: {} }],
        })}
        plugins={[boothManifest]}
        loaded={[
          { manifest: { id: "shop.booth" }, modules: new Map(), failures: [] },
        ]}
        mounts={boothMount}
      />,
    );

    expect(screen.getByText("shop.booth could not be loaded")).toBeDefined();
    expect(screen.getByText("still here")).toBeDefined();
  });

  test("a module whose default is not a component is refused, not rendered", () => {
    // A plugin is external code. Letting React throw on a number would take
    // the object page down over one bad plugin.
    render(
      <ObjectPage
        api={api}
        object={flat({ regions: [{ property: "booth", instance: 1, fields: {} }] })}
        plugins={[boothManifest]}
        loaded={[loadedWith("shop.booth", "./panel", { default: 42 })]}
        mounts={boothMount}
      />,
    );

    expect(screen.getByText("shop.booth could not be loaded")).toBeDefined();
  });

  test("a panel whose property the object does not carry never appears", () => {
    function Panel(): React.JSX.Element {
      return <span>should not be here</span>;
    }

    render(
      <ObjectPage
        api={api}
        object={flat({ regions: [{ property: "pdf", instance: 1, fields: {} }] })}
        plugins={[boothManifest]}
        loaded={[loadedWith("shop.booth", "./panel", { default: Panel })]}
        mounts={[{ namespace: "pdf", instance: 1 }]}
      />,
    );

    expect(screen.queryByText("should not be here")).toBeNull();
  });
});

describe("values that could not be placed", () => {
  test("a defect is shown", () => {
    // Only defects reach the page; values under an uninstalled plugin were
    // filtered out in the bridge, so anything here is worth interrupting for.
    render(
      <ObjectPage
        api={api}
        object={flat({
          skipped: [{ path: "42//title", reason: "malformed path: empty segment" }],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.getByText(/malformed path/)).toBeDefined();
  });
});

describe("the pure parts", () => {
  test("instances of one property are counted", () => {
    const counts = instanceCounts([
      { property: "booth", instance: 1, fields: {} },
      { property: "booth", instance: 2, fields: {} },
      { property: "pdf", instance: 1, fields: {} },
    ]);

    expect(counts.get("booth")).toBe(2);
    expect(counts.get("pdf")).toBe(1);
  });

  test("a contribution for another instance stays out of this region", () => {
    const region = { property: "booth", instance: 1, fields: {} };
    const contributions = [
      { plugin: "a", property: "booth", instance: 1, value: "./panel" },
      { plugin: "b", property: "booth", instance: 2, value: "./panel" },
    ];

    expect(panelsIn(region, contributions, []).map((p) => p.plugin)).toEqual(["a"]);
  });

  test("a contribution from a plugin that loaded nothing carries no component", () => {
    const region = { property: "booth", instance: 1, fields: {} };
    const contributions = [
      { plugin: "shop.booth", property: "booth", instance: 1, value: "./panel" },
    ];

    const resolved = panelsIn(region, contributions, []);

    expect(resolved).toHaveLength(1);
    expect(resolved[0]?.component).toBeUndefined();
  });
});

describe("where the object sits", () => {
  test("a path is shown with its size", () => {
    // A file manager that cannot say where a file is has not said much.
    render(
      <ObjectPage
        api={api}
        object={flat({
          locations: [{ path: "Clothing/outfit.zip", kind: "file", size: 2048 }],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.getByText(/Clothing\/outfit\.zip/)).toBeDefined();
    expect(screen.getByText(/2\.0 KB/)).toBeDefined();
  });

  test("an object spanning two paths shows both", () => {
    // 43 seed products are an extracted folder plus the zip it came from.
    // Showing one would hide half of what the user owns.
    render(
      <ObjectPage
        api={api}
        object={flat({
          locations: [
            { path: "Outfit", kind: "folder", size: null },
            { path: "Outfit.zip", kind: "file", size: 900 },
          ],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.getByText(/^Outfit\/$/)).toBeDefined();
    expect(screen.getByText(/Outfit\.zip/)).toBeDefined();
  });

  test("an object with a location is not called empty", () => {
    // "Nothing recorded yet" over a file that plainly exists reads as a bug.
    render(
      <ObjectPage
        api={api}
        object={flat({ locations: [{ path: "a.txt", kind: "file", size: 3 }] })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.queryByText("Nothing recorded yet")).toBeNull();
  });

  test("a grouping with nothing at all still says so", () => {
    render(
      <ObjectPage api={api} object={flat()} plugins={[]} loaded={[]} mounts={[]} />,
    );

    expect(screen.getByText("Nothing recorded yet")).toBeDefined();
  });
});

describe("what an untitled object is called", () => {
  test("the filename stands in for a title", () => {
    render(
      <ObjectPage
        api={api}
        object={flat({
          locations: [
            { path: ".AMBERWAY/CLOTHS/Cinder_Maid.zip", kind: "file", size: 10 },
          ],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Cinder_Maid.zip",
    );
  });

  test("a real title wins over the filename", () => {
    render(
      <ObjectPage
        api={api}
        object={flat({
          shared: { title: [{ value: "Cinder Maid", from: null }] },
          locations: [{ path: "Cinder_Maid.zip", kind: "file", size: 10 }],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Cinder Maid");
  });

  test("a grouping has no filename to fall back on", () => {
    // An object with no location genuinely has no name until somebody gives
    // it one, and inventing one would be worse than saying so.
    expect(fallbackTitle(flat())).toBeUndefined();
  });

  test("a folder path uses its last segment", () => {
    expect(
      fallbackTitle(flat({ locations: [{ path: "a/b/Outfit", kind: "folder", size: null }] })),
    ).toBe("Outfit");
  });
});

describe("sizes", () => {
  test("a folder has none", () => {
    expect(sizeSuffix(null)).toBe("");
  });

  test("bytes stay whole and anything larger gets one decimal", () => {
    expect(sizeSuffix(512)).toBe(" · 512 B");
    expect(sizeSuffix(2048)).toBe(" · 2.0 KB");
    expect(sizeSuffix(5_000_000)).toBe(" · 4.8 MB");
  });
});

describe("a property with nothing written under it", () => {
  test("still gets a region and its plugin's panel", () => {
    // A .zip is an archive before any plugin writes a thing about it. Keying
    // panel visibility on which properties hold fields would show a plugin's
    // panel only once that plugin had already written something -- which is
    // backwards, and is what removing the `present: true` marker exposed.
    function Panel(): React.JSX.Element {
      return <span>the archive panel</span>;
    }

    const archive: Manifest = {
      id: "yukifile.archive",
      contributes: { properties: ["archive"], panels: { archive: "./panel" } },
    };

    render(
      <ObjectPage
        api={api}
        object={flat({
          carries: ["archive#1"],
          regions: [],
          locations: [{ path: "outfit.zip", kind: "file", size: 900 }],
        })}
        plugins={[archive]}
        loaded={[loadedWith("yukifile.archive", "./panel", { default: Panel })]}
        mounts={[{ namespace: "archive", instance: 1 }]}
      />,
    );

    expect(screen.getByText("the archive panel")).toBeDefined();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Archive");
  });

  test("a carried property with fields keeps them", () => {
    render(
      <ObjectPage
        api={api}
        object={flat({
          carries: ["booth#1"],
          regions: [{ property: "booth", instance: 1, fields: { item_id: "9000001" } }],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    // A row: the name and the value side by side.
    const row = screen.getByText("9000001").closest(".yk-field");
    expect(row?.textContent).toContain("Item id");
  });

  test("regions follow the order the object carries them in", () => {
    render(
      <ObjectPage
        api={api}
        object={flat({ carries: ["archive#1", "pdf#1"], regions: [] })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(["Archive", "Pdf"]);
  });

  test("an empty file or folder region is not drawn", () => {
    // Everything on disk carries one of the two. A heading over an empty
    // space on every page says nothing; one with a field in it still draws.
    render(
      <ObjectPage
        api={api}
        object={flat({
          carries: ["folder#1", "file#1", "archive#1"],
          regions: [{ property: "file", instance: 1, fields: { note: "x" } }],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(["File", "Archive"]);
  });
});

describe("editing, when the page has something to write with", () => {
  /** An app that accepts every write, and an api the editor can read from. */
  function appWith() {
    return { objectValueSet: vi.fn(async () => "replaced" as const) };
  }
  const readable = {
    objectEdges: async () => [],
    pathList: async () => [],
    termVocabularies: async () => [],
    fileUrl: async (path: string) => `asset://${path}`,
  } as unknown as Api;

  test("a read-only page draws no pencils", () => {
    render(
      <ObjectPage
        api={api}
        object={flat({ shared: { title: [{ value: "Cinder Maid", from: null }] } })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
      />,
    );

    expect(screen.queryByRole("button", { name: "Edit title" })).toBeNull();
  });

  test("a shared field is written bare, whichever source was showing", async () => {
    // The person's own value outranks a shop's. Starting from the shop's
    // text and writing `title`, not `booth#1/title`, is what makes it theirs.
    const app = appWith();
    const onChanged = vi.fn();
    render(
      <ObjectPage
        api={readable}
        app={app as unknown as AppApi}
        object={flat({
          id: "42",
          shared: { title: [{ value: "shop name", from: "booth#1" }] },
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
        onChanged={onChanged}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "my name" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(app.objectValueSet).toHaveBeenCalledWith("42", "title", "my name"));
    expect(onChanged).toHaveBeenCalled();
  });

  test("a region's field is written under its property and instance", async () => {
    const app = appWith();
    render(
      <ObjectPage
        api={readable}
        app={app as unknown as AppApi}
        object={flat({
          id: "42",
          regions: [{ property: "booth", instance: 2, fields: { price: "2900" } }],
        })}
        plugins={[]}
        loaded={[]}
        mounts={[]}
        onChanged={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit price" }));
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "3000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(app.objectValueSet).toHaveBeenCalledWith("42", "booth#2/price", "3000"));
  });
});

describe("ways out of a page", () => {
  const linked = {
    objectEdges: async () => [
      { kind: "supports", target: "term", vocab: "avatar", term: "manuka" },
      { kind: "contains", target: "object", id: "7" },
    ],
    termList: async () => [{ vocab: "avatar", id: "manuka", label: "Manuka" }],
    fileUrl: async (path: string) => `asset://${path}`,
  } as unknown as Api;

  const vrchat: Manifest = { id: "vrc", contributes: { properties: ["vrchat"], facets: ["category"] } };

  test("a term the object points at is a link to everything else pointing at it", async () => {
    const onTerm = vi.fn();
    render(<ObjectPage api={linked} object={flat()} plugins={[]} loaded={[]} mounts={[]} onTerm={onTerm} />);
    fireEvent.click(await screen.findByText("Manuka"));
    expect(onTerm).toHaveBeenCalledWith("avatar", "manuka");
    expect(screen.getByText("Supports avatar")).toBeDefined();
    // What it holds is the grid's to show; the page counts it.
    expect(screen.getByText("1 object")).toBeDefined();
  });

  test("a facet value in a region is a link to everything else showing it", async () => {
    const onField = vi.fn();
    render(
      <ObjectPage
        api={linked}
        object={flat({ regions: [{ property: "vrchat", instance: 1, fields: { category: "Hair", status: "confirmed" } }] })}
        plugins={[vrchat]}
        loaded={[]}
        mounts={[{ namespace: "vrchat", instance: 1 }]}
        onField={onField}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Hair" }));
    expect(onField).toHaveBeenCalledWith("category", "Hair");
    // A field no plugin filters by stays text.
    expect(screen.queryByRole("button", { name: "confirmed" })).toBeNull();
  });

  test("a plugin's action is offered at the top of the page and says what it did", async () => {
    const runObjectAction = vi.fn(async () => ({ summary: "listing fetched", changed: true }));
    const shop: Manifest = {
      id: "shop.booth",
      contributes: { properties: ["booth"], actions: { booth: ["fetch listing"] }, action_module: "./actions" },
    };
    const onChanged = vi.fn();
    render(
      <ObjectPage
        api={linked}
        app={{ objectValueSet: vi.fn() } as unknown as AppApi}
        object={flat({ id: "42", regions: [{ property: "booth", instance: 1, fields: {} }] })}
        plugins={[shop]}
        loaded={[loadedWith("shop.booth", "./actions", { runObjectAction })]}
        mounts={boothMount}
        onChanged={onChanged}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fetch listing" }));
    expect(await screen.findByText("listing fetched")).toBeDefined();
    expect(runObjectAction).toHaveBeenCalledWith(expect.objectContaining({ objectId: "42", property: "booth", instance: 1 }));
    expect(onChanged).toHaveBeenCalled();
  });
});

describe("undoing what a source said", () => {
  const fetched = flat({
    id: "42",
    shared: {
      title: [
        { value: "mine", from: null },
        { value: "another shop's title", from: "booth#1" },
      ],
      vendor: [
        { value: "黒鳥ケモノ工房", from: "booth#1" },
        { value: "Studio Umbel", from: "vrchat#1" },
      ],
    },
    regions: [{ property: "booth", instance: 1, fields: { item_id: "9000006" } }],
  });

  test("names its own fields and its shares of the common ones, and nothing a person typed", () => {
    expect(pathsSaidBy(fetched.regions[0]!, fetched).sort()).toEqual(["booth#1/item_id", "booth#1/title", "booth#1/vendor"]);
  });

  test("clears them after asking", async () => {
    const objectValueSet = vi.fn(async () => "replaced");
    const objectPropertyAdd = vi.fn(async () => undefined);
    const onChanged = vi.fn();
    const linked = {
      objectEdges: async () => [],
      termList: async () => [],
      fileUrl: async (path: string) => `asset://${path}`,
    } as unknown as Api;
    render(
      <ObjectPage
        api={linked}
        app={{ objectValueSet, objectPropertyAdd } as unknown as AppApi}
        object={fetched}
        plugins={[]}
        loaded={[]}
        mounts={boothMount}
        onChanged={onChanged}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(objectValueSet).toHaveBeenCalledTimes(3));
    expect(objectValueSet).toHaveBeenCalledWith("42", "booth#1/vendor", "");
    expect(objectValueSet).not.toHaveBeenCalledWith("42", "title", "");
    // Still a Booth product, so the section stays to take the right number.
    expect(objectPropertyAdd).toHaveBeenCalledWith("42", "booth");
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});
