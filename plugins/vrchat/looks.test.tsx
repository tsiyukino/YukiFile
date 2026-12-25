import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, Pointer } from "../../src/plugin-host/commands.js";
import type { ViewProps } from "../../src/plugin-host/panel.js";
import { looksFor, newId, packageFor } from "./looks.js";
import { rowsFrom } from "./packages.js";
import type { Slot } from "./wardrobe.js";
import Wardrobe from "./wardrobe-view.js";

const slot = (id: string, onDisk: string[], base?: string): Slot => ({ id, label: id, onDisk, listed: [], base });

describe("whose look it is", () => {
  const [lumi, kohaku] = [slot("lumi", ["1", "2"], "8"), slot("kohaku", ["2", "3"])];
  const of = (avatar: Slot, items: string[]) => looksFor(avatar, [{ id: "a", label: "a", items }], [lumi, kohaku]).length;

  test("the avatar's whose base is in it, and nobody else's", () => {
    expect(of(lumi, ["8", "2"])).toBe(1);
    expect(of(kohaku, ["8", "2"])).toBe(0);
  });

  test("one with no base in it is anybody's it has something for", () => {
    expect(of(lumi, ["2"])).toBe(1);
    expect(of(kohaku, ["2"])).toBe(1);
    expect(of(lumi, ["3"])).toBe(0);
  });
});

test("two looks of one name are two looks", () => {
  expect(newId("Rainy Day!", [])).toBe("rainy-day");
  expect(newId("Rainy Day!", [{ id: "rainy-day" }, { id: "rainy-day-2" }])).toBe("rainy-day-3");
  expect(newId("!!!", [])).toBe("look");
  expect(newId("雨の日", [])).toBe("雨の日");
});

test("the package is the avatar's own, then one for anybody", () => {
  const roster = ["Lumi", "Kohaku"].map((label) => ({ id: label.toLowerCase(), label, spellings: [label], common: false, isNew: false }));
  const files = ["Coat_Lumi.unitypackage", "Coat_Kohaku.unitypackage", "Coat_Textures.unitypackage"];
  const rows = rowsFrom(files.map((path) => ({ path, member: undefined, size: null })), roster, new Set());
  expect(packageFor(rows, "kohaku")?.name).toBe("Coat_Kohaku.unitypackage");
  expect(packageFor(rows, "mirelle")?.name).toBe("Coat_Textures.unitypackage");
  expect(packageFor([], "kohaku")).toBeUndefined();
});

const NAMES: Record<string, string> = { "8": "Lumi base", "1": "Coat", "2": "Bob" };

function wardrobe({ look }: { look: boolean }) {
  const pointers: Record<string, Pointer[]> = {
    "avatar:lumi": [{ object: "8", kind: "base" }, { object: "1", kind: "owned" }, { object: "2", kind: "owned" }],
    "look:rainy": [{ object: "1", kind: "worn" }, { object: "8", kind: "worn" }],
  };
  const imported = new Set(["Lumi base"]);
  const api = {
    termDetails: async (vocab: string) =>
      vocab === "avatar"
        ? [{ id: "lumi", label: "Lumi", aliases: [], uses: 3 }]
        : look
          ? [{ id: "rainy", label: "Rainy walk", aliases: [], uses: 2 }]
          : [],
    termObjects: async (vocab: string, term: string) => pointers[`${vocab}:${term}`] ?? [],
    objectSummaries: async (ids: string[]) => ids.map((id) => ({ id, name: NAMES[id], path: NAMES[id], kind: "folder", facets: {} })),
    objectFlat: async (id: string) => ({ id, shared: {}, locations: [{ path: NAMES[id], kind: "folder", size: null }] }),
    fsWalk: async (under: string) => [{ path: `${under}_Lumi.unitypackage`, kind: "file", size: 1, mtime: null }],
    unityProjects: async () => [{ key: "p", name: "Kitchen", version: null, at: 0 }],
    unityImported: vi.fn(async (_project: string, packages: { path: string }[]) =>
      packages.map(({ path }) => ({ present: imported.has(path.split("/")[0] ?? "") ? 5 : 0, total: 5 })),
    ),
    importPropose: vi.fn(async (_label: string, _document: string) => ({ written: 0, edges: 3, pending: null })),
  };
  const fileOpen = vi.fn(async () => undefined);
  const onChanged = vi.fn();
  const props = { api, generation: 0, onOpen: vi.fn(), onShow: vi.fn(), onChanged, press: (work: (lent: unknown) => unknown) => work({ fileOpen }) };
  render(<Wardrobe {...(props as unknown as ViewProps)} />);
  return { api, fileOpen, imported, onChanged };
}

describe("on the wardrobe page", () => {
  test("what is ticked is kept as a look, with the avatar in it", async () => {
    const { api, onChanged } = wardrobe({ look: false });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select Coat" }));
    const maker = screen.getByRole("group", { name: "A new look" });
    fireEvent.change(within(maker).getByRole("textbox"), { target: { value: "Rainy walk" } });
    fireEvent.click(within(maker).getByRole("button", { name: "Keep as a look" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    const document = JSON.parse(api.importPropose.mock.calls[0]?.[1] ?? "") as { terms: unknown[]; objects: { paths: string[] }[] };
    expect(document.terms).toEqual([{ vocab: "look", id: "rainy-walk", label: "Rainy walk", aliases: [] }]);
    expect(document.objects.map((object) => object.paths[0])).toEqual(["Lumi base", "Coat"]);
    expect(screen.queryByRole("group", { name: "A new look" })).toBeNull();
  });

  test("a look opened is a list to work down, ticked again on coming back from Unity", async () => {
    const { fileOpen, imported } = wardrobe({ look: true });
    fireEvent.click(await screen.findByRole("button", { name: /Rainy walk/ }));
    const sheet = await screen.findByRole("region", { name: "Rainy walk" });
    expect(await within(sheet).findByText("1 of 2 imported")).toBeDefined();
    expect(within(sheet).getAllByRole("listitem")[0]?.textContent).toContain("Lumi base");

    fireEvent.click(within(sheet).getByRole("button", { name: "Import Coat_Lumi.unitypackage into Unity" }));
    expect(fileOpen).toHaveBeenCalledWith("Coat/Coat_Lumi.unitypackage", null);
    imported.add("Coat");
    fireEvent.focus(window);
    expect(await within(sheet).findByText("2 of 2 imported")).toBeDefined();
  });
});
