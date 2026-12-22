import { describe, expect, test, vi } from "vitest";

import type { ObjectActionProps } from "../../src/plugin-host/panel.js";
import { runObjectAction } from "./actions.js";
import type { FlatObject } from "../../src/plugin-host/commands.js";
import { hostAllowed } from "../../src/plugin-host/press.js";
import manifest from "./manifest.json";
import { listingFrom, listingUrl, listingValues, sameShop, shopMismatch, yen } from "./booth.js";

const answer = JSON.stringify({
  id: 9000003,
  name: "【12アバター対応】Soft Wolfcut",
  price: "¥ 1,200",
  shop: { name: "Tiny Orchard", subdomain: "tinyorchard" },
  images: [{ original: "https://booth.pximg.net/x/original.jpg", resized: "https://booth.pximg.net/x/c/300x300/resized.jpg" }],
});

describe("reading a listing", () => {
  test("the fields the plugin stores, out of what the shop sends", () => {
    expect(listingFrom(answer)).toEqual({
      ok: true,
      listing: {
        title: "【12アバター対応】Soft Wolfcut",
        price: "1200",
        vendor: "Tiny Orchard",
        // The original first: a cover is kept at up to 512 pixels.
        image: "https://booth.pximg.net/x/original.jpg",
        images: ["https://booth.pximg.net/x/original.jpg", "https://booth.pximg.net/x/c/300x300/resized.jpg"],
      },
    });
  });

  test("the pictures a listing names are on a host the plugin may reach", () => {
    // They are not on booth.pm. Every fetch once came back without its
    // picture because the image host was missing from this list, and the
    // refusal was swallowed.
    const hosts = manifest.contributes.hosts;
    expect(hostAllowed(hosts, "https://booth.pximg.net/c/300x300_a2_g5/abc/i/1000002/x_base_resized.jpg")).toBe(true);
    expect(hostAllowed(hosts, "https://booth.pm/en/items/1000002.json")).toBe(true);
    expect(hostAllowed(hosts, "https://umbel.booth.pm/items/1000002")).toBe(true);
  });

  test("a field that moved costs the field, not the fetch", () => {
    const read = listingFrom(JSON.stringify({ name: "x", price: null, shop: "gone", images: "none" }));
    expect(read).toEqual({ ok: true, listing: { title: "x" } });
  });

  test("not JSON, or no name, is not a listing", () => {
    expect(listingFrom("<html>")).toMatchObject({ ok: false });
    expect(listingFrom(JSON.stringify({ price: "¥ 100" }))).toMatchObject({ ok: false, problem: "The listing has no name" });
  });

  test("yen in every spelling, and nothing when there are no digits", () => {
    expect(yen("¥ 1,200")).toBe("1200");
    expect(yen("1200 JPY")).toBe("1200");
    expect(yen(800)).toBe("800");
    expect(yen("free")).toBeUndefined();
    expect(yen(null)).toBeUndefined();
  });

  test("the endpoint names the item", () => {
    expect(listingUrl("9000003")).toBe("https://booth.pm/en/items/9000003.json");
  });
});

describe("the fetch listing action", () => {
  function pressed(fields: Record<string, string>, locations = [{ path: "Hair/wolfcut.zip", kind: "file" as const, size: 1 }]) {
    const api = {
      objectFlat: vi.fn(async (): Promise<FlatObject> => ({
        id: "1",
        shared: {},
        regions: [{ property: "booth", instance: 1, fields }],
        skipped: [],
        carries: ["booth#1"],
        locations,
      })),
      termDetails: vi.fn(async () => [{ id: "mirelle", label: "Mirelle", aliases: ["ミレル"], uses: 1 }]),
      httpGet: vi.fn(async () => ({ status: 200, body: answer })),
      coverFetch: vi.fn(async () => ".yukifile/covers/abc.png"),
      importPropose: vi.fn(async (_label: string, _document: string) => ({ written: 4, unchanged: 0, objects_created: 0, terms: 0, edges: 0, pending: null })),
    };
    const props: ObjectActionProps = {
      api: api as unknown as ObjectActionProps["api"],
      action: "fetch listing",
      objectId: "1",
      property: "booth",
      instance: 1,
    };
    return { api, props };
  }

  test("fetches by item number, stores the picture, and proposes under booth#1", async () => {
    const { api, props } = pressed({ item_id: "9000003" });

    const result = await runObjectAction(props);

    expect(api.httpGet).toHaveBeenCalledWith("https://booth.pm/en/items/9000003.json");
    expect(api.coverFetch).toHaveBeenCalledWith("https://booth.pximg.net/x/original.jpg");
    const document = JSON.parse(api.importPropose.mock.calls[0]?.[1] ?? "{}") as { objects: Array<{ paths: string[]; values: Record<string, string> }> };
    expect(document.objects[0]?.paths).toEqual(["Hair/wolfcut.zip"]);
    expect(document.objects[0]?.values).toEqual({
      "booth#1/title": "【12アバター対応】Soft Wolfcut",
      "booth#1/price": "1200",
      "booth#1/vendor": "Tiny Orchard",
      "booth#1/url": "https://booth.pm/ja/items/9000003",
      "booth#1/cover": ".yukifile/covers/abc.png",
    });
    expect(result).toMatchObject({ summary: "4 fields filled in", changed: true });
  });

  test("the avatars a listing names become links to them", async () => {
    const { api, props } = pressed({ item_id: "1" });
    const listing = { name: "Lantern", variations: [{ name: "ミレル用" }, { name: "Full set" }], tags: [{ name: "3D" }] };
    api.httpGet.mockImplementation(async () => ({ status: 200, body: JSON.stringify(listing) }));

    expect((await runObjectAction(props)).summary).toContain("fits 1 avatar");
    const document = JSON.parse(api.importPropose.mock.calls[0]?.[1] ?? "{}") as { terms: unknown[]; objects: { edges: unknown[] }[] };
    expect(document.objects[0]?.edges).toEqual([{ kind: "supports", term: "avatar:mirelle" }]);
    // It is in the vocabulary already, so nothing is added to it.
    expect(document.terms).toEqual([]);
  });

  test("the number is read out of the url when there is no item_id", async () => {
    const { api, props } = pressed({ url: "https://tinyorchard.booth.pm/items/9000002" });
    await runObjectAction(props);
    expect(api.httpGet).toHaveBeenCalledWith("https://booth.pm/en/items/9000002.json");
  });

  test("no number, no location, or a shop that answers badly: said, not fetched or proposed", async () => {
    const none = pressed({});
    expect(await runObjectAction(none.props)).toMatchObject({ changed: false, summary: expect.stringContaining("No listing number") });
    expect(none.api.httpGet).not.toHaveBeenCalled();

    const nowhere = pressed({ item_id: "1" }, []);
    expect(await runObjectAction(nowhere.props)).toMatchObject({ changed: false, summary: "This object is not on disk" });

    const gone = pressed({ item_id: "1" });
    gone.api.httpGet.mockImplementation(async () => ({ status: 404, body: "" }));
    expect(await runObjectAction(gone.props)).toMatchObject({ changed: false, summary: "Booth answered 404 for item 1" });
    expect(gone.api.importPropose).not.toHaveBeenCalled();
  });

  test("a picture that will not fetch costs the picture, not the listing, and says why", async () => {
    const { api, props } = pressed({ item_id: "1" });
    api.coverFetch.mockImplementation(async () => {
      throw { kind: "unreadable", detail: "x" };
    });

    const result = await runObjectAction(props);

    const document = JSON.parse(api.importPropose.mock.calls[0]?.[1] ?? "{}") as { objects: Array<{ values: Record<string, string> }> };
    expect(document.objects[0]?.values["booth#1/cover"]).toBeUndefined();
    expect(document.objects[0]?.values["booth#1/title"]).toBeDefined();
    expect(result.summary).toContain("no picture: x could not be read");
    // Both sizes were tried before giving up.
    expect(api.coverFetch).toHaveBeenCalledTimes(2);
  });

  test("the smaller picture is tried when the original will not come", async () => {
    const { api, props } = pressed({ item_id: "1" });
    api.coverFetch.mockImplementationOnce(async () => {
      throw new Error("too large");
    });
    await runObjectAction(props);
    const document = JSON.parse(api.importPropose.mock.calls[0]?.[1] ?? "{}") as { objects: Array<{ values: Record<string, string> }> };
    expect(document.objects[0]?.values["booth#1/cover"]).toBe(".yukifile/covers/abc.png");
    expect(api.coverFetch).toHaveBeenLastCalledWith("https://booth.pximg.net/x/c/300x300/resized.jpg");
  });

  test("a listing by another shop than the object says is written when pressed, with a warning", async () => {
    const { api, props } = pressed({ item_id: "1000003" });
    api.objectFlat.mockImplementation(async () => ({
      id: "1",
      shared: { vendor: [{ value: "Studio Umbel", from: "vrchat#1" }] },
      regions: [{ property: "booth", instance: 1, fields: { item_id: "1000003" } }],
      skipped: [],
      carries: ["booth#1"],
      locations: [{ path: "Clothing/Paper Raincoat", kind: "folder", size: null }],
    }));
    const result = await runObjectAction(props);
    expect(api.importPropose).toHaveBeenCalled();
    expect(result.summary).toContain("item 1000003 is by Tiny Orchard, but this object says Studio Umbel: check the listing number");
  });
});

describe("checking a listing against the object", () => {
  const object = (vendor: string | undefined) => ({
    regions: [{ property: "booth", instance: 1, fields: { item_id: "1000002" } }],
    shared: {
      title: [{ value: "Paper Raincoat", from: "booth#1" }],
      ...(vendor ? { vendor: [{ value: vendor, from: "vrchat#1" }] } : {}),
    },
  });

  test("a region's values are its own fields and its shared ones", () => {
    expect(listingValues(object(undefined), "booth", 1)).toEqual({ item_id: "1000002", title: "Paper Raincoat" });
  });

  test("two spellings of one shop are one shop", () => {
    expect(sameShop("Studio Umbel", "studio umbel")).toBe(true);
    expect(sameShop("_Encore", "Encore")).toBe(true);
    expect(sameShop("Kumori", "Kumori shop")).toBe(true);
    expect(sameShop("ちいさな果樹園", "Studio Umbel")).toBe(false);
  });

  test("a shop that disagrees with the vendor is named; with nothing to compare, nothing is", () => {
    expect(shopMismatch("ちいさな果樹園", object("Studio Umbel"), "booth", 1)).toEqual({
      shop: "ちいさな果樹園",
      files: "Studio Umbel",
    });
    expect(shopMismatch("Studio Umbel", object("Studio Umbel"), "booth", 1)).toBeUndefined();
    expect(shopMismatch("ちいさな果樹園", object(undefined), "booth", 1)).toBeUndefined();
  });
});
