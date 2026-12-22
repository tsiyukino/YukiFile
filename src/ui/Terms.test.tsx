import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, AppApi } from "../plugin-host/commands.js";
import type { Ask } from "./ask.js";
import { TermList, TermPage, type TermRef } from "./Terms.js";

const DETAILS: Record<string, unknown[]> = {
  avatar: [
    { id: "mirelle", label: "ミレル", aliases: ["Mirelle"], uses: 2 },
    { id: "rokka", label: "rokka", aliases: [], uses: 0 },
  ],
  author: [{ id: "velvetine", label: "Velvetine", aliases: [], uses: 1 }],
};

function apiWith(over: Partial<Record<keyof Api, unknown>> = {}): Api {
  return {
    termVocabularies: async () => ["avatar", "author"],
    termDetails: async (vocab: string) => DETAILS[vocab] ?? [],
    termObjects: async () => [
      { object: "1", kind: "supports" },
      { object: "1", kind: "owned" },
      { object: "2", kind: "supports" },
    ],
    objectSummaries: async (ids: string[]) =>
      ids.map((id) => ({ id, name: id === "1" ? "Cinder Maid" : "Low Ponytail", path: `${id}.zip`, kind: "file" })),
    ...over,
  } as unknown as Api;
}

function list(over: { api?: Api; app?: Partial<AppApi>; declared?: string[]; onSelect?: (term: TermRef) => void } = {}) {
  const onChanged = vi.fn();
  render(
    <TermList
      api={over.api ?? apiWith()}
      app={(over.app ?? {}) as AppApi}
      declared={over.declared ?? []}
      generation={0}
      selected={undefined}
      onSelect={over.onSelect ?? (() => undefined)}
      onChanged={onChanged}
    />,
  );
  return { onChanged };
}

describe("the list", () => {
  test("shows the first vocabulary's names, with how much points at each", async () => {
    list();
    expect(await screen.findByText("ミレル")).toBeDefined();
    expect(screen.getByText("2")).toBeDefined();
  });

  test("a name is found by any of its spellings", async () => {
    list();
    await screen.findByText("ミレル");
    fireEvent.change(screen.getByLabelText("Find or create avatar"), { target: { value: "mire" } });
    expect(screen.getByText("ミレル")).toBeDefined();
    expect(screen.queryByText("rokka")).toBeNull();
  });

  test("switching vocabulary lists its names", async () => {
    list();
    await screen.findByText("ミレル");
    fireEvent.change(screen.getByLabelText("Vocabulary"), { target: { value: "author" } });
    expect(await screen.findByText("Velvetine")).toBeDefined();
  });

  test("choosing one hands up where it lives", async () => {
    const onSelect = vi.fn();
    list({ onSelect });
    fireEvent.click(await screen.findByText("rokka"));
    expect(onSelect).toHaveBeenCalledWith({ vocab: "avatar", id: "rokka" });
  });

  test("a vocabulary a plugin declares can take its first name", async () => {
    const termCreate = vi.fn(async () => ({ vocab: "tag", id: "cute", label: "cute" }));
    const onSelect = vi.fn();
    const { onChanged } = list({
      api: apiWith({ termVocabularies: async () => [] }),
      app: { termCreate },
      declared: ["tag"],
      onSelect,
    });
    fireEvent.change(await screen.findByLabelText("Find or create tag"), { target: { value: "cute" } });
    fireEvent.click(await screen.findByText("Create “cute”"));
    await waitFor(() => expect(termCreate).toHaveBeenCalledWith("tag", "cute"));
    expect(onSelect).toHaveBeenCalledWith({ vocab: "tag", id: "cute" });
    expect(onChanged).toHaveBeenCalled();
  });

  test("a library with no vocabulary says so", async () => {
    list({ api: apiWith({ termVocabularies: async () => [] }) });
    expect(await screen.findByText(/holds no vocabulary/)).toBeDefined();
  });
});

function page(over: { api?: Api; app?: Partial<AppApi>; ask?: Partial<Ask>; id?: string; onSelect?: (id: string) => void } = {}) {
  const onTerm = vi.fn();
  const onReport = vi.fn();
  render(
    <TermPage
      api={over.api ?? apiWith()}
      app={(over.app ?? {}) as AppApi}
      ask={(over.ask ?? {}) as Ask}
      term={{ vocab: "avatar", id: over.id ?? "mirelle" }}
      generation={0}
      onSelect={over.onSelect ?? (() => undefined)}
      onShowInGrid={() => undefined}
      onTerm={onTerm}
      onChanged={() => undefined}
      onReport={onReport}
    />,
  );
  return { onTerm, onReport };
}

describe("the page", () => {
  test("what points at it, grouped by kind, counted by object", async () => {
    page();
    expect(await screen.findByText("ミレル")).toBeDefined();
    expect(screen.getByText(/2 objects/)).toBeDefined();
    expect(screen.getByText("Supports avatar")).toBeDefined();
    expect(screen.getByText("Owned avatar")).toBeDefined();
    expect(screen.getAllByText("Cinder Maid")).toHaveLength(2);
    expect(screen.getAllByText("Low Ponytail")).toHaveLength(1);
  });

  test("an object in it opens", async () => {
    const onSelect = vi.fn();
    page({ onSelect });
    fireEvent.click(await screen.findByText("Low Ponytail"));
    expect(onSelect).toHaveBeenCalledWith("2");
  });

  test("one nothing points at says so rather than drawing nothing", async () => {
    page({ api: apiWith({ termObjects: async () => [] }), id: "rokka" });
    expect(await screen.findByText("Nothing points at it yet.")).toBeDefined();
  });

  test("one the vocabulary no longer holds is a different fact from an empty one", async () => {
    page({ id: "gone" });
    expect(await screen.findByText("No such name")).toBeDefined();
  });

  test("a refusal is shown", async () => {
    page({ api: apiWith({ termObjects: async () => { throw { kind: "storage", detail: "x" }; } }) });
    expect(await screen.findByText("The library's own file could not be read: x")).toBeDefined();
  });

  test("another spelling is added", async () => {
    const termAliasAdd = vi.fn(async () => undefined);
    page({ app: { termAliasAdd }, ask: { text: async () => "ミレルちゃん" } });
    fireEvent.click(await screen.findByRole("button", { name: "Add a name" }));
    await waitFor(() => expect(termAliasAdd).toHaveBeenCalledWith("avatar", "mirelle", "ミレルちゃん"));
  });

  test("merging moves to the one that is kept", async () => {
    const termMerge = vi.fn(async () => undefined);
    const { onTerm } = page({ app: { termMerge } });
    fireEvent.click(await screen.findByRole("button", { name: "Merge…" }));
    fireEvent.click(await screen.findByText("rokka"));
    await waitFor(() => expect(termMerge).toHaveBeenCalledWith("avatar", "mirelle", "rokka"));
    await waitFor(() => expect(onTerm).toHaveBeenCalledWith({ vocab: "avatar", id: "rokka" }));
  });

  test("deleting asks, and does nothing on a no", async () => {
    const termForget = vi.fn(async () => undefined);
    const { onTerm } = page({ app: { termForget }, ask: { confirm: async () => false } });
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await Promise.resolve();
    expect(termForget).not.toHaveBeenCalled();
    expect(onTerm).not.toHaveBeenCalled();
  });
});
