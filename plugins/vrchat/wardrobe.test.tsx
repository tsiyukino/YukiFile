import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, Pointer, Summary } from "../../src/plugin-host/commands.js";
import type { Press } from "../../src/plugin-host/press.js";
import { inOrder, shelvesOf, slotFrom } from "./wardrobe.js";
import Wardrobe from "./wardrobe-view.js";

const pointers: Record<string, Pointer[]> = {
  mirelle: [
    { object: "1", kind: "owned" },
    { object: "1", kind: "supports" },
    { object: "2", kind: "supports" },
    { object: "9", kind: "base" },
  ],
  toffee: [{ object: "1", kind: "owned" }, { object: "3", kind: "owned" }],
  rokka: [],
};

const row = (id: string, name: string, category?: string): Summary => ({
  id,
  name,
  path: name,
  kind: "folder",
  facets: category ? { category, vendor: "Studio Umbel" } : {},
});
const rows = [row("1", "Lantern", "Clothing"), row("2", "Raincoat", "Clothing"), row("3", "Ribbon", "Hair"), row("9", "Mirelle base", "Bases")];

describe("an avatar's slot", () => {
  test("what is on disk and what is only listed are kept apart", () => {
    expect(slotFrom({ id: "mirelle", label: "Mirelle" }, pointers["mirelle"] ?? [])).toEqual({
      id: "mirelle",
      label: "Mirelle",
      onDisk: ["1"],
      listed: ["2"],
      base: "9",
    });
  });

  test("avatars at hand come first, then the ones with most to wear; an empty one is left out", () => {
    const slots = ["toffee", "rokka", "mirelle"].map((id) => slotFrom({ id, label: id }, pointers[id] ?? []));
    expect(inOrder(slots).map((slot) => slot.id)).toEqual(["mirelle", "toffee"]);
  });

  test("the fullest shelf first, what nobody sorted last, and no card repeats its shelf", () => {
    const shelves = shelvesOf([row("a", "a"), row("b", "b"), row("c", "c", "Hair"), row("d", "d", "Clothing"), row("e", "e", "Clothing")]);
    expect(shelves.map((shelf) => [shelf.category, shelf.rows.length])).toEqual([["Clothing", 2], ["Hair", 1], ["", 2]]);
    expect(shelves[0]?.rows[0]?.facets).toEqual({ vendor: "Studio Umbel" });
  });
});

function show(over: Partial<Api> = {}) {
  const api = {
    termDetails: async (vocab: string) =>
      vocab === "avatar" ? Object.keys(pointers).map((id) => ({ id, label: id, aliases: [], uses: pointers[id]?.length ?? 0 })) : [],
    termObjects: async (_vocab: string, term: string) => pointers[term] ?? [],
    objectSummaries: async (ids: readonly string[]) => rows.filter((summary) => ids.includes(summary.id)),
    ...over,
  } as unknown as Api;
  const out = { onOpen: vi.fn(), onShow: vi.fn() };
  render(<Wardrobe api={api} press={vi.fn() as unknown as Press} generation={0} onChanged={vi.fn()} {...out} />);
  return out;
}

describe("the wardrobe", () => {
  test("opens on the avatar at hand and shows what there is for it", async () => {
    const { onOpen } = show();
    const clothes = await screen.findByRole("region", { name: "mirelle" });
    fireEvent.click(await within(clothes).findByRole("button", { name: /Lantern/ }));
    expect(onOpen).toHaveBeenCalledWith("1");
    expect(within(clothes).getByText(/The shop says these fit/)).toBeDefined();
  });

  test("another avatar is a click away, and the grid is another", async () => {
    const { onShow } = show();
    fireEvent.click(await screen.findByRole("button", { name: /^toffee/ }));
    const clothes = await screen.findByRole("region", { name: "toffee" });
    expect(await within(clothes).findByText("Ribbon")).toBeDefined();
    fireEvent.click(within(clothes).getByRole("button", { name: "Show in the library" }));
    expect(onShow).toHaveBeenCalledWith({ terms: [{ vocab: "avatar", term: "toffee" }] });
  });

  test("a library with no avatars says how to get some", async () => {
    show({ termDetails: async () => [] });
    expect(await screen.findByText("No avatars yet")).toBeDefined();
  });
});
