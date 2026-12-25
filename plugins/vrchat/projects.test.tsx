import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, Imported, Look, PackageAt } from "../../src/plugin-host/commands.js";
import type { ViewProps } from "../../src/plugin-host/panel.js";
import VrchatPanel from "./panel.js";
import { ownerOf, shareOf, sharesOf, stockOf } from "./projects.js";
import Projects from "./projects-view.js";

const PRODUCTS = [
  { id: "1", path: "Clothing/Velvet Overture", name: "Velvet Overture" },
  { id: "2", path: "Hair/Puffy Bob.zip", name: "Puffy Bob" },
  { id: "3", path: "Gimmick/notes", name: "Only notes" },
];

/** Two projects: the dress is in Kohaku, half of the hair is in Lumi. */
function library({ seen = ["kohaku", "lumi"], projects = ["kohaku", "lumi"] }: { seen?: string[]; projects?: string[] } = {}) {
  const read = new Set(seen);
  const has: Record<string, (at: PackageAt) => Imported> = {
    kohaku: (at) => ({ present: at.path.includes("Velvet") ? 10 : 0, total: 10 }),
    lumi: (at) => ({ present: at.path.includes("Puffy") ? 5 : 1, total: 10 }),
  };
  const api = {
    unityProjects: vi.fn(async () => projects.map((key) => ({ key, name: key[0]?.toUpperCase() + key.slice(1), version: "2022.3.22f1", at: 0 }))),
    unityImported: vi.fn(async (project: string, packages: PackageAt[], look: Look) => {
      if (look !== "known") read.add(project);
      return read.has(project) ? packages.map((at) => has[project]?.(at) ?? null) : null;
    }),
    objectQuery: async () => ({ ids: PRODUCTS.map(({ id }) => id), total: PRODUCTS.length }),
    pathList: async () => PRODUCTS.map(({ id, path }) => ({ path, object: id })),
    fsWalk: async (under: string | null) =>
      under === null
        ? [
            { path: "Clothing/Velvet Overture/for Lumi/a.unitypackage", kind: "file", size: 1, mtime: null },
            { path: "Clothing/Velvet Overture/b.unitypackage", kind: "file", size: 1, mtime: null },
            { path: "Hair/Puffy Bob.zip", kind: "file", size: 1, mtime: null },
            { path: "Gimmick/notes/readme.txt", kind: "file", size: 1, mtime: null },
          ]
        : [{ path: "b.unitypackage", kind: "file", size: 1, mtime: null }],
    archiveList: async () => [{ path: "bob.unitypackage", size: 1, compressed_size: 1, is_dir: false, escapes_root: false }],
    objectSummaries: async (ids: string[]) =>
      ids.map((id) => ({ id, name: PRODUCTS.find((product) => product.id === id)?.name, path: null, cover: null, facets: { category: "Clothing" } })),
    objectFlat: async () => ({ id: "1", shared: {}, regions: [], skipped: [], carries: [], locations: [{ path: "Clothing/Velvet Overture", kind: "folder", size: null }] }),
    termDetails: async () => [],
    fileUrl: async () => "",
  };
  return api as unknown as Api & typeof api;
}

describe("whether a package is in a project", () => {
  test("a file or two missing does not matter, and a shop's shared logo is not an import", () => {
    expect(shareOf({ present: 97, total: 100 })).toBe("whole");
    expect(shareOf({ present: 50, total: 100 })).toBe("part");
    expect(shareOf({ present: 3, total: 100 })).toBeUndefined();
    expect(shareOf({ present: 0, total: 0 })).toBeUndefined();
    expect(shareOf(null)).toBeUndefined();
  });

  test("a product sold as a package an avatar is in once any one of them is", () => {
    const stock = [{ id: "1", packages: [{ path: "a" }, { path: "b" }] }, { id: "2", packages: [{ path: "c" }] }];
    const shares = sharesOf(stock, [{ present: 0, total: 9 }, { present: 9, total: 9 }, { present: 4, total: 9 }]);
    expect([...shares]).toEqual([["1", "whole"], ["2", "part"]]);
  });

  test("a file belongs to the nearest thing above it", () => {
    const at = new Map([["a", "1"], ["a/b", "2"]]);
    expect(ownerOf("a/b/c/d.zip", at)).toBe("2");
    expect(ownerOf("a/bc/d.zip", at)).toBe("1");
    expect(ownerOf("z/d.zip", at)).toBeUndefined();
  });

  test("the stock is every package, loose or zipped, by product", async () => {
    expect(await stockOf(library())).toEqual([
      {
        id: "1",
        packages: [
          { path: "Clothing/Velvet Overture/for Lumi/a.unitypackage", member: null },
          { path: "Clothing/Velvet Overture/b.unitypackage", member: null },
        ],
      },
      { id: "2", packages: [{ path: "Hair/Puffy Bob.zip", member: "bob.unitypackage" }] },
    ]);
  });
});

const show = (api: Api): void => {
  const props = { api, generation: 0, onOpen: vi.fn(), onShow: vi.fn(), onChanged: vi.fn(), press: vi.fn() };
  render(<Projects {...(props as unknown as ViewProps)} />);
};

describe("the projects page", () => {
  test("says what is in the project last worked in, and what is only partly in another", async () => {
    show(library());
    expect(await screen.findByText("Velvet Overture")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /^Lumi/ }));
    const lumi = await screen.findByRole("region", { name: "Lumi" });
    expect(await within(lumi).findByText(/Only partly there/)).toBeDefined();
    expect(within(lumi).getByText("Puffy Bob")).toBeDefined();
  });

  test("what was never imported waits for every project, and leaves out what has no package", async () => {
    show(library({ projects: ["kohaku"], seen: [] }));
    fireEvent.click(await screen.findByRole("button", { name: /^In no project/ }));
    const unused = await screen.findByRole("region", { name: "In no project" });
    expect(within(unused).getByText("Puffy Bob")).toBeDefined();
    expect(within(unused).queryByText("Only notes")).toBeNull();
    expect(within(unused).queryByText("Velvet Overture")).toBeNull();
  });

  test("with no project it says where to name one", async () => {
    show(library({ projects: [] }));
    expect(await screen.findByText("No Unity projects found")).toBeDefined();
  });
});

describe("the panel", () => {
  test("names the projects a package is in, and reads a new project only when asked", async () => {
    const api = library({ seen: [] });
    render(<VrchatPanel api={api} objectId="1" property="vrchat" instance={1} />);
    const look = await screen.findByRole("button", { name: "Look whether 2 Unity projects have it" });
    expect(api.unityImported.mock.calls.every(([, , how]) => how === "known")).toBe(true);
    fireEvent.click(look);
    expect(await screen.findByText("In Kohaku")).toBeDefined();
    await waitFor(() => expect(screen.queryByRole("button", { name: /Look whether/ })).toBeNull());
  });
});
