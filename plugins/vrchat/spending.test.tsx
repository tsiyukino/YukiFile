import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { ViewProps } from "../../src/plugin-host/panel.js";
import { type Priced, pricedFrom, sumsBy, sumsByAvatar, total } from "./spending.js";
import Spending from "./spending-view.js";

const priced = (id: string, price: number | undefined, vendor?: string, category?: string): Priced => ({ id, name: id, price, vendor, category });

describe("adding it up", () => {
  const products = [
    priced("coat", 2000, "Studio Umbel", "Clothing"),
    priced("boots", 1500, "Studio Umbel", "Clothing"),
    priced("bob", 3000, "Kumori", "Hair"),
    priced("gift", 0, "Kumori"),
    priced("unknown", undefined, "Nook"),
  ];

  test("a product with no price is not a free one", () => {
    expect(pricedFrom({ id: "1", name: "a", path: null, kind: null, facets: { price: "¥ 1,200" } }).price).toBe(1200);
    expect(pricedFrom({ id: "1", name: "a", path: null, kind: null, facets: { price: "0" } }).price).toBe(0);
    expect(pricedFrom({ id: "1", name: "a", path: null, kind: null, facets: {} }).price).toBeUndefined();
    expect(total(products)).toBe(6500);
  });

  test("the shop that took most comes first, and one nobody priced last", () => {
    expect(sumsBy(products, "vendor").map(({ key, yen, products: n }) => [key, yen, n])).toEqual([
      ["Studio Umbel", 3500, 2],
      ["Kumori", 3000, 2],
      ["Nook", 0, 1],
    ]);
  });

  test("what fits two avatars counts for both, and the avatar itself counts once", () => {
    const slots = [
      { id: "lumi", label: "Lumi", onDisk: ["coat", "bob"], listed: ["boots"], base: "bob" },
      { id: "kohaku", label: "Kohaku", onDisk: ["coat"], listed: [], base: undefined },
      { id: "rokka", label: "Rokka", onDisk: [], listed: ["coat"], base: undefined },
    ];
    expect(sumsByAvatar(products, slots).map(({ key, yen }) => [key, yen])).toEqual([["lumi", 5000], ["kohaku", 2000]]);
  });
});

function show(prices: Record<string, string>) {
  const ids = ["1", "2", "3"];
  const api = {
    objectQuery: async () => ({ ids, total: ids.length }),
    termDetails: async () => [],
    objectSummaries: async () => ids.map((id) => ({ id, name: `Product ${id}`, facets: { vendor: "Kumori", ...(prices[id] ? { price: prices[id] } : {}) } })),
  };
  const out = { onOpen: vi.fn(), onShow: vi.fn() };
  render(<Spending {...({ api, generation: 0, onChanged: vi.fn(), press: vi.fn(), ...out } as unknown as ViewProps)} />);
  return out;
}

describe("the spending page", () => {
  test("says the sum, what is missing from it, and leads back to the things", async () => {
    const { onOpen, onShow } = show({ "1": "1200", "2": "800" });
    expect((await screen.findByText("In all")).nextElementSibling?.textContent).toBe("¥2,000");
    fireEvent.click(screen.getByRole("button", { name: "Show them" }));
    expect(onShow).toHaveBeenLastCalledWith({ properties: ["vrchat", "booth"], fields: [{ field: "price", value: null }] });

    fireEvent.click(within(screen.getByRole("region", { name: "By shop" })).getByRole("button", { name: "Kumori" }));
    expect(onShow).toHaveBeenLastCalledWith({ fields: [{ field: "vendor", value: "Kumori" }] });
    const most = screen.getByRole("region", { name: "What cost most" });
    fireEvent.click(within(most).getAllByRole("button")[0] as HTMLElement);
    expect(onOpen).toHaveBeenCalledWith("1");
  });

  test("with no price anywhere, says where they come from instead of zero", async () => {
    show({});
    expect(await screen.findByText("No prices yet")).toBeDefined();
  });
});
