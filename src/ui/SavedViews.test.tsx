import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, AppApi, SettingRow } from "../plugin-host/commands.js";
import type { Ask } from "./ask.js";
import { FAVOURITES, isFavourite, setFavourite } from "./favourite.js";
import { NOTHING, onlyField, onlyTerm, withText } from "./filters.js";
import { SavedViews, useViews } from "./SavedViews.js";
import { freshId, keyOf, sameNarrowing, viewsFrom, written, type SavedView } from "./views.js";

const HAIR: SavedView = { id: "1", name: "Hair", narrowing: onlyField("category", "Hair"), sort: "newest" };

describe("a view as a setting", () => {
  test("reads back as it was saved", () => {
    expect(viewsFrom([{ key: keyOf("1"), value: written(HAIR) }])).toEqual([HAIR]);
  });

  test("one that does not read is left out, and so is any other setting", () => {
    const settings: SettingRow[] = [
      { key: "theme", value: "dark" },
      { key: "view.2", value: "{" },
      { key: "view.3", value: "null" },
      { key: "view.4", value: JSON.stringify({ name: "Everything", narrowing: NOTHING }) },
      { key: "view.5", value: JSON.stringify({ name: "Odd", narrowing: { fields: [{ field: 3 }, { field: "vendor", value: null }] }, sort: "size" }) },
    ];
    expect(viewsFrom(settings)).toEqual([{ id: "5", name: "Odd", narrowing: { ...NOTHING, fields: [{ field: "vendor", value: null }] }, sort: "name" }]);
  });

  test("a new one never takes the place of another", () => {
    expect(freshId([])).toBe("1");
    expect(freshId([{ ...HAIR, id: "2" }])).toBe("3");
    expect(freshId([{ ...HAIR, id: "3" }, { ...HAIR, id: "1" }])).toBe("4");
  });

  test("the order things were chosen in does not make another view", () => {
    const one = { ...NOTHING, properties: ["zip", "pdf"] };
    expect(sameNarrowing(one, { ...one, properties: ["pdf", "zip"] })).toBe(true);
    expect(sameNarrowing(one, withText(one, "x"))).toBe(false);
  });
});

function show(settings: SettingRow[], narrowing = NOTHING) {
  const held = new Map(settings.map((row) => [row.key, row.value]));
  const app = {
    settingAll: vi.fn(async () => [...held].map(([key, value]) => ({ key, value }))),
    settingSet: vi.fn(async (key: string, value: string) => void (value === "" ? held.delete(key) : held.set(key, value))),
  };
  const api = { objectQuery: vi.fn(async (filter: object) => ({ ids: [], total: JSON.stringify(filter).includes("favourite") ? 7 : 42 })) };
  const ask = { text: vi.fn(async () => "Mine") } as unknown as Ask;
  const onShow = vi.fn();
  function Page(): React.JSX.Element {
    const views = useViews(app as unknown as AppApi, ask, () => undefined);
    return (
      <>
        <SavedViews api={api as unknown as Api} held={views} narrowing={narrowing} sort="name" onShow={onShow} generation={0} />
        <button onClick={() => void views.save(onlyTerm("avatar", "airi"), "newest")}>keep</button>
      </>
    );
  }
  render(<Page />);
  return { app, onShow, held };
}

describe("the views in the sidebar", () => {
  test("each says how many it holds, and pressing it shows them in its order", async () => {
    const { onShow } = show([{ key: keyOf("1"), value: written(HAIR) }]);
    fireEvent.click(await screen.findByRole("button", { name: "Hair 42" }));
    expect(onShow).toHaveBeenCalledWith(HAIR.narrowing, "newest");
    expect(screen.getByRole("button", { name: "Favourites 7" })).toBeDefined();
  });

  test("saving one asks for a name and adds it", async () => {
    const { held } = show([]);
    fireEvent.click(screen.getByText("keep"));
    expect(await screen.findByRole("button", { name: /^Mine/ })).toBeDefined();
    expect(JSON.parse(held.get("view.1") ?? "")).toMatchObject({ name: "Mine", sort: "newest" });
  });

  test("one can be removed", async () => {
    const { app } = show([{ key: keyOf("1"), value: written(HAIR) }]);
    fireEvent.click(await screen.findByRole("button", { name: "What to do with Hair" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove this view" }));
    await waitFor(() => expect(app.settingSet).toHaveBeenCalledWith("view.1", ""));
    await waitFor(() => expect(screen.queryByText("Hair")).toBeNull());
  });
});

describe("a favourite", () => {
  test("is a field written, reported with the way back", async () => {
    const objectsFieldSet = vi.fn(async () => ({ changed: 1, unchanged: 0 }));
    const onReport = vi.fn();
    const onChanged = vi.fn();
    await setFavourite({ app: { objectsFieldSet }, onReport, onChanged }, ["1"], true);
    expect(objectsFieldSet).toHaveBeenCalledWith(["1"], "favourite", "yes");
    expect(onReport).toHaveBeenCalledWith(expect.objectContaining({ undo: "objects.field.set" }));
    expect(onChanged).toHaveBeenCalled();
    expect(FAVOURITES.fields).toEqual([{ field: "favourite", value: "yes" }]);
    expect(isFavourite({ facets: { favourite: "yes" } })).toBe(true);
    expect(isFavourite({})).toBe(false);
  });
});
