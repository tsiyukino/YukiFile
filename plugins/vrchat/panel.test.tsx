import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, FlatObject } from "../../src/plugin-host/commands.js";
import type { Press } from "../../src/plugin-host/press.js";
import BoothPanel from "./booth-panel.js";
import VrchatPanel from "./panel.js";

function object(property: string, fields: Record<string, string>): FlatObject {
  return {
    id: "1",
    shared: {},
    regions: [{ property, instance: 1, fields }],
    skipped: [],
    carries: [`${property}#1`],
    locations: [],
  };
}

const avatars = [
  { id: "mirelle", label: "Mirelle", aliases: [], uses: 2 },
  { id: "toffee", label: "Toffee", aliases: [], uses: 1 },
];

/** An outfit sold as one package per avatar, one of them still zipped. */
function outfit(over: Partial<Api> = {}): Api {
  return {
    objectFlat: async () => ({ ...object("vrchat", {}), locations: [{ path: "Clothing/Lantern", kind: "folder", size: null }] }),
    fsWalk: async () => [
      { path: "Lantern_Toffee.unitypackage", kind: "file", size: 2048, mtime: null },
      { path: "more.zip", kind: "file", size: 9, mtime: null },
      { path: "readme.txt", kind: "file", size: 9, mtime: null },
    ],
    archiveList: async () => [
      { path: "x/Lantern_Mirelle.unitypackage", size: 4096, compressed_size: 1, is_dir: false, escapes_root: false },
    ],
    termDetails: async () => avatars,
    termObjects: async (_vocab: string, term: string) => (term === "mirelle" ? [{ object: "7", kind: "base" }] : []),
    ...over,
  } as unknown as Api;
}

describe("the VRChat panel", () => {
  test("lists every package, the one for an avatar at hand first", async () => {
    render(<VrchatPanel api={outfit()} objectId="1" property="vrchat" instance={1} />);

    const rows = await screen.findAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Lantern_Mirelle.unitypackage · 4.0 KBMirelle",
      "Lantern_Toffee.unitypackage · 2.0 KBToffee",
    ]);
  });

  test("hands the chosen package to the system, from inside its zip", async () => {
    const fileOpen = vi.fn(async () => undefined);
    const press = ((work: (api: unknown) => unknown) => work({ fileOpen })) as unknown as Press;
    render(<VrchatPanel api={outfit()} objectId="1" property="vrchat" instance={1} press={press} />);

    fireEvent.click(await screen.findByRole("button", { name: "Import Lantern_Mirelle.unitypackage into Unity" }));
    expect(await screen.findByText("Lantern_Mirelle.unitypackage was handed to Unity")).toBeDefined();
    expect(fileOpen).toHaveBeenCalledWith("Clothing/Lantern/more.zip", "x/Lantern_Mirelle.unitypackage");
  });

  test("an archive that will not open is named, and the rest is listed", async () => {
    const api = outfit({ archiveList: async () => Promise.reject({ kind: "not_an_archive" }) });
    render(<VrchatPanel api={api} objectId="1" property="vrchat" instance={1} />);
    expect(await screen.findByText("Could not look inside Clothing/Lantern/more.zip")).toBeDefined();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  test("a product with nothing to import says so", async () => {
    render(<VrchatPanel api={outfit({ fsWalk: async () => [] })} objectId="1" property="vrchat" instance={1} />);
    expect(await screen.findByText("No Unity package inside.")).toBeDefined();
  });
});

describe("the Booth panel", () => {
  test("the listing as a link, with its price", async () => {
    const api = {
      objectFlat: async () =>
        object("booth", { url: "https://booth.pm/ja/items/1", price: "800", title: "Low Ponytail" }),
    } as unknown as Api;

    render(<BoothPanel api={api} objectId="1" property="booth" instance={1} />);

    const link = await screen.findByRole("link", { name: "Low Ponytail" });
    expect(link.getAttribute("href")).toBe("https://booth.pm/ja/items/1");
    expect(screen.getByText(/¥800/)).toBeDefined();
  });
});

describe("the Booth panel, as the store really holds a listing", () => {
  // Title, price, url and vendor are shared: they arrive among the object's
  // sources, attributed to booth#1, not in the region's own fields.
  function stored(vendorFromFiles?: string) {
    return {
      objectFlat: async () => ({
        id: "1",
        shared: {
          title: [{ value: "Paper Raincoat", from: "booth#1" }],
          price: [{ value: "500", from: "booth#1" }],
          url: [{ value: "https://booth.pm/ja/items/1000002", from: "booth#1" }],
          vendor: [
            { value: "ちいさな果樹園", from: "booth#1" },
            ...(vendorFromFiles ? [{ value: vendorFromFiles, from: "vrchat#1" }] : []),
          ],
        },
        regions: [{ property: "booth", instance: 1, fields: { item_id: "1000002" } }],
        skipped: [],
        carries: ["booth#1"],
        locations: [],
      }),
    } as unknown as Api;
  }

  test("shows the listing rather than saying none is recorded", async () => {
    render(<BoothPanel api={stored()} objectId="1" property="booth" instance={1} />);
    const link = await screen.findByRole("link", { name: "Paper Raincoat" });
    expect(link.getAttribute("href")).toBe("https://booth.pm/ja/items/1000002");
    expect(screen.getByText(/ちいさな果樹園 · ¥500 · #1000002/)).toBeDefined();
    expect(screen.queryByText("No listing recorded.")).toBeNull();
  });

  test("warns when the shop is not the vendor the files name", async () => {
    render(<BoothPanel api={stored("Studio Umbel")} objectId="1" property="booth" instance={1} />);
    expect(await screen.findByText(/This listing is by ちいさな果樹園, but this object says Studio Umbel/)).toBeDefined();
  });
});
