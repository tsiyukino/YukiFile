import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { beforeAll, describe, expect, test, vi } from "vitest";

import type { ViewProps } from "../../src/plugin-host/panel.js";
import { offerKit } from "../../src/ui/kit.js";

// Loaded as the application loads them: the kit first, then the modules.
let sizesOf: (entries: readonly object[], paths: readonly string[]) => Map<string, number>;
let DiskUse: ComponentType<ViewProps>;

beforeAll(async () => {
  offerKit();
  ({ sizesOf } = await import(/* @vite-ignore */ "./disk-use.js" as string));
  DiskUse = (await import(/* @vite-ignore */ "./view.js" as string)).default;
});

const file = (path: string, size: number) => ({ path, kind: "file", size, mtime: null });

const api = {
  settingGet: async () => null,
  fsWalk: async () => [{ path: "Hair", kind: "folder", size: null, mtime: null }, file("Hair/a.zip", 2048), file("Hats/b/x", 1024), file("Hats/b/y", 5120)],
  pathList: async () => [
    { path: "Hair", object: "1" },
    { path: "Hair/a.zip", object: "2" },
    { path: "Hats/b", object: "3" },
  ],
  objectQuery: async () => ({ ids: ["1", "2", "3"], total: 3 }),
  objectSummaries: async () => [
    { id: "1", name: "Hair", path: "Hair", kind: "folder", children: 1 },
    { id: "2", name: "a.zip", path: "Hair/a.zip", kind: "file", children: 0, facets: { category: "Hair" } },
    { id: "3", name: "b", path: "Hats/b", kind: "folder", children: 0 },
  ],
};

describe("the disk use example", () => {
  test("a folder weighs what is in it, and a name that only starts alike does not count", () => {
    const sizes = sizesOf([file("Hat/a", 1), file("Hats/b", 2), file("Hat/deep/c", 4)], ["Hat", "Hat/deep"]);
    expect([...sizes]).toEqual([["Hat", 5], ["Hat/deep", 4]]);
  });

  test("the page counts each file once and leads to the grid and to an object", async () => {
    const onShow = vi.fn();
    const onOpen = vi.fn();
    const props = { api, generation: 0, onShow, onOpen, onChanged: vi.fn(), press: vi.fn() } as unknown as ViewProps;
    render(<DiskUse {...props} />);
    expect(await screen.findByText("8.0 KB in 2 objects")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /^Hair/ }));
    expect(onShow).toHaveBeenCalledWith({ fields: [{ field: "category", value: "Hair" }] });
    fireEvent.click(screen.getByText("b · 6.0 KB"));
    expect(onOpen).toHaveBeenCalledWith("3");
  });
});
