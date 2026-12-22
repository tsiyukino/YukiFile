import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, AppApi, Edge, FlatObject } from "../plugin-host/commands.js";
import type { Manifest } from "../plugin-host/types.js";
import { ObjectEditor } from "./ObjectEditor.js";

const plugins: Manifest[] = [
  { id: "x.pdf", contributes: { properties: ["pdf"], file_types: { pdf: ["pdf"] } } },
  { id: "x.vrc", contributes: { properties: ["vrchat", "paper"], vocabularies: ["avatar"] } },
];

function object(over: Partial<FlatObject> = {}): FlatObject {
  return {
    id: "1",
    shared: {},
    regions: [],
    skipped: [],
    carries: ["pdf#1", "paper#1"],
    locations: [{ path: "Papers/a.pdf", kind: "file", size: 10 }],
    ...over,
  };
}

function world(edges: Edge[] = []) {
  const api = {
    objectEdges: vi.fn(async () => edges),
    objectSummaries: vi.fn(async (ids: string[]) =>
      ids.map((id) => ({ id, name: `object ${id}`, path: null, kind: null })),
    ),
    objectQuery: vi.fn(async () => ({ ids: ["1", "7"], total: 2 })),
  };
  const app = {
    objectPropertyAdd: vi.fn(async () => undefined),
    objectPropertyRemove: vi.fn(async () => undefined),
    objectEdgeAdd: vi.fn(async () => undefined),
    objectEdgeRemove: vi.fn(async () => undefined),
    objectPathAdd: vi.fn(async () => undefined),
    objectPathRemove: vi.fn(async () => undefined),
  };
  const onChanged = vi.fn();
  return { api: api as unknown as Api, app: app as unknown as AppApi, calls: { api, app }, onChanged };
}

function show(w: ReturnType<typeof world>, over: Partial<FlatObject> = {}) {
  return render(
    <ObjectEditor api={w.api} app={w.app} object={object(over)} plugins={plugins} onChanged={w.onChanged} />,
  );
}

describe("what it is", () => {
  test("a chosen property can be taken off; a factual one cannot", async () => {
    const w = world();
    show(w);

    expect(screen.getByRole("button", { name: "Remove Paper" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Remove Pdf" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Remove Paper" }));
    await waitFor(() => expect(w.calls.app.objectPropertyRemove).toHaveBeenCalledWith("1", "paper"));
    expect(w.onChanged).toHaveBeenCalled();
  });

  test("the properties not carried are offered", async () => {
    const w = world();
    show(w);

    // vrchat is the one semantic property this object does not carry.
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(w.calls.app.objectPropertyAdd).toHaveBeenCalledWith("1", "vrchat"));
  });
});

describe("what it is linked to", () => {
  test("links are listed by name, and one can be removed as it was read", async () => {
    const edge: Edge = { kind: "requires", target: "object", id: "9" };
    const w = world([edge, { kind: "supports", target: "term", vocab: "avatar", term: "mirelle" }]);
    show(w);

    fireEvent.click(await screen.findByRole("button", { name: "Remove Requires object 9" }));

    // The target goes back in the shape it arrived, kind included.
    await waitFor(() => expect(w.calls.app.objectEdgeRemove).toHaveBeenCalledWith("1", "requires", edge));
    // Names are on the page itself, not here.
    expect(screen.queryByText(/Mirelle/)).toBeNull();
  });

  test("what a grouping holds is counted, not listed", async () => {
    show(world([{ kind: "contains", target: "object", id: "2" }, { kind: "contains", target: "object", id: "3" }]));

    expect(await screen.findByText("Holds 2 objects, shown in the library")).toBeDefined();
    expect(screen.queryByText("object 2")).toBeNull();
  });

  test("another object is found by name and linked", async () => {
    const w = world();
    show(w);

    fireEvent.change(screen.getByLabelText("Find an object to link"), { target: { value: "outfit" } });
    fireEvent.click(await screen.findByText("object 7"));

    await waitFor(() =>
      expect(w.calls.app.objectEdgeAdd).toHaveBeenCalledWith("1", "requires", { target: "object", id: "7" }),
    );
  });
});

describe("where it sits", () => {
  test("a location can be taken away", async () => {
    const w = world();
    show(w);

    fireEvent.click(screen.getByRole("button", { name: "Remove Papers/a.pdf" }));

    await waitFor(() => expect(w.calls.app.objectPathRemove).toHaveBeenCalledWith("1", "Papers/a.pdf"));
  });

  test("another location is added with its kind", async () => {
    const w = world();
    show(w);

    fireEvent.change(screen.getByLabelText("Also at"), { target: { value: "Papers/a" } });
    fireEvent.change(screen.getByLabelText("Which is a"), { target: { value: "folder" } });
    fireEvent.click(screen.getByRole("button", { name: "Add location" }));

    await waitFor(() =>
      expect(w.calls.app.objectPathAdd).toHaveBeenCalledWith("1", { path: "Papers/a", kind: "folder" }),
    );
  });

  test("a grouping says it sits nowhere", () => {
    const w = world();
    show(w, { locations: [] });

    expect(screen.getByText("Nowhere on disk: it only groups others.")).toBeDefined();
  });

  test("a refusal from the core is shown", async () => {
    const w = world();
    (w.calls.app.objectPathAdd as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      throw { kind: "path_taken", detail: "Papers/a" };
    });
    show(w);

    fireEvent.change(screen.getByLabelText("Also at"), { target: { value: "Papers/a" } });
    fireEvent.click(screen.getByRole("button", { name: "Add location" }));

    expect(await screen.findByText("Another object already sits at Papers/a")).toBeDefined();
    expect(w.onChanged).not.toHaveBeenCalled();
  });
});
