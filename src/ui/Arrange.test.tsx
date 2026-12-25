import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { setLanguage } from "../i18n/index.js";
import type { Api, AppApi } from "../plugin-host/commands.js";
import { ArrangeDialog, gather, meant, PATTERN, spoken, type ArrangeProps } from "./Arrange.js";

afterEach(() => setLanguage("en"));

const DETAIL = { fields: ["category", "vendor"], vocabularies: ["avatar"] };

/** A dress as a folder and a zip, a hat with no shop, and a ghost. */
function world(stored: string | null = null) {
  const api = {
    pathList: async () => [
      { path: "in/ND", object: "1" },
      { path: "ND.zip", object: "1" },
      { path: "hat.zip", object: "2" },
      { path: "gone.zip", object: "3" },
    ],
    fsWalk: async () => [
      { path: "in", kind: "folder" },
      { path: "in/ND", kind: "folder" },
      { path: "ND.zip", kind: "file" },
      { path: "hat.zip", kind: "file" },
    ],
    objectSummaries: vi.fn(async (ids: string[]) =>
      ids.map((id) => ({
        id,
        facets: id === "1" ? { title: "Night Dress", category: "Clothing", vendor: "Moth" } : { category: "Hats" },
        terms: [{ vocab: "avatar", id: "a", label: "Karin" }, ...(id === "1" ? [{ vocab: "avatar", id: "b", label: "Airi" }] : [])],
      })),
    ),
    settingGet: async () => stored,
  } as unknown as Api;
  const app = {
    fileArrange: vi.fn(async (moves: unknown[]) => ({ paths: [], moved: moves.length, cleared: 1 })),
    settingSet: vi.fn(async () => undefined),
  };
  return { api, app };
}

function show(over: Partial<ArrangeProps> = {}, held = world()) {
  const [onDone, onClose] = [vi.fn(), vi.fn()];
  render(
    <ArrangeDialog
      api={held.api}
      app={held.app as unknown as AppApi}
      mode="arrange"
      among={{ objects: "all" }}
      detail={DETAIL}
      onClose={onClose}
      onDone={onDone}
      {...over}
    />,
  );
  return { ...held, onDone };
}

test("what is known of a thing is gathered once for everywhere it sits", async () => {
  const { api } = world();
  const { things } = await gather(api, { objects: "all" }, DETAIL);
  expect(things.map((thing) => thing.path)).toEqual(["in/ND", "ND.zip", "hat.zip"]);
  expect(things[0]?.facts).toEqual({ title: "Night Dress", category: "Clothing", vendor: "Moth", avatar: "Several" });
  // Untitled, so it goes by its file's name; one avatar, so it has a name.
  expect(things[2]?.facts).toMatchObject({ title: "hat", avatar: "Karin" });
});

test("a pattern is read in the language it was written in and kept in none", () => {
  const tokens = ["title", "category", "n"];
  setLanguage("zh-CN");
  expect(spoken("{category}/{n:3} {title} {other}", tokens)).toBe("{分类}/{序号:3} {标题} {other}");
  expect(meant("{分类}/{序号:3} {title}", tokens)).toBe("{category}/{n:3} {title}");
});

describe("the dialog", () => {
  test("shows every move and what stays, then makes exactly those", async () => {
    const { app, onDone } = show();
    const preview = await screen.findByRole("region", { name: "What will change" });
    expect(within(preview).getByTitle("Clothing/Moth/Night Dress.zip")).toBeTruthy();
    expect(screen.getByText("2 change, 1 stay, with no vendor")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Skip a folder level when nothing is known for it"));
    fireEvent.click(await screen.findByRole("button", { name: "Move 3 items" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(app.fileArrange).toHaveBeenCalledWith(
      [
        { from: "in/ND", to: "Clothing/Moth/Night Dress" },
        { from: "ND.zip", to: "Clothing/Moth/Night Dress.zip" },
        { from: "hat.zip", to: "Hats/hat.zip" },
      ],
      true,
    );
    expect(app.settingSet).toHaveBeenCalledWith(PATTERN, "{category}/{vendor}/{title}");
    expect(onDone.mock.calls[0]?.[0]).toMatchObject({ undo: "file.arrange", detail: "1 empty folder cleared away" });
  });

  test("starts from the last pattern and says when a token means nothing", async () => {
    show({}, world("{category}/"));
    const box = await screen.findByLabelText<HTMLInputElement>("Pattern");
    await waitFor(() => expect(box.value).toBe("{category}/"));
    fireEvent.change(box, { target: { value: "{colour}/{title}" } });
    expect(screen.getByText("Nothing here is called {colour}")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Move 0 items" }).disabled).toBe(true);
  });

  test("a refusal is shown and the dialog stays", async () => {
    const held = world();
    held.app.fileArrange.mockRejectedValueOnce({ kind: "not_changed", detail: '"x" is already there' });
    const { onDone } = show({}, held);
    fireEvent.click(await screen.findByRole("button", { name: "Move 2 items" }));
    expect(await screen.findByText(/already there/)).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });

  test("renames where things are, by finding and replacing", async () => {
    const { app } = show({ mode: "rename", among: { paths: ["ND.zip", "hat.zip"] } });
    fireEvent.change(screen.getByLabelText("Find"), { target: { value: "nd" } });
    fireEvent.change(screen.getByLabelText("Replace with"), { target: { value: "Night Dress" } });
    fireEvent.click(await screen.findByRole("button", { name: "Rename 1 item" }));
    await waitFor(() => expect(app.fileArrange).toHaveBeenCalledWith([{ from: "ND.zip", to: "Night Dress.zip" }], false));
  });
});
