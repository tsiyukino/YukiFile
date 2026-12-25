import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { setLanguage } from "../i18n/index.js";
import type { AppApi, Deed } from "../plugin-host/commands.js";
import { Activity, byDay } from "./Activity.js";
import type { Report } from "./command.js";
import { nextToRedo, nextToUndo, objectOf, tell } from "./deeds.js";
import { useDeeds } from "./useDeeds.js";

afterEach(() => setLanguage("en"));

function deed(id: number, over: Partial<Deed> = {}): Deed {
  return { id, at: id * 1000, kind: "file.move", detail: { count: 1, name: "a.zip", into: "Hats" }, undone: null, reversible: true, ...over };
}

/** An app that holds these deeds and flips them, keeping count. */
function journal(...held: Deed[]) {
  const deeds = new Map(held.map((one) => [one.id, one]));
  let clock = 1_000_000;
  const app = {
    deedList: vi.fn((before: number | null, limit: number) =>
      Promise.resolve(
        [...deeds.values()]
          .filter((one) => before === null || one.id < before)
          .sort((a, b) => b.id - a.id)
          .slice(0, limit),
      ),
    ),
    deedFlip: vi.fn((id: number) => {
      const one = deeds.get(id);
      if (!one) throw new Error("no such deed");
      const next = { ...one, undone: one.undone === null ? ++clock : null };
      deeds.set(id, next);
      return Promise.resolve(next);
    }),
  };
  return { app: app as unknown as AppApi, flipped: () => app.deedFlip.mock.calls.map(([id]) => id), refuse: app.deedFlip };
}

function use(app: AppApi) {
  const reports: Report[] = [];
  const changed = vi.fn();
  const { result } = renderHook(() => useDeeds(app, (report) => reports.push(report), changed));
  return { deeds: result.current, reports, changed };
}

describe("a deed in words", () => {
  test("one thing is named and several are counted", () => {
    expect(tell(deed(1)).title).toBe("Moved a.zip to Hats");
    expect(tell(deed(1, { detail: { count: 3, into: "" } })).title).toBe("Moved 3 items to the library root");
  });

  test("a link reads as its label does, in the language of now", () => {
    const linked = deed(1, { kind: "objects.edge.add", detail: { count: 2, kind: "contains", target: "Box" } });
    expect(tell(linked)).toMatchObject({ title: "Linked 2 objects", detail: "Contains: Box" });
    setLanguage("zh-CN");
    expect(tell(linked)).toMatchObject({ title: "关联了 2 个条目", detail: "包含: Box" });
  });

  test("one from a later version is shown by its name rather than not at all", () => {
    expect(tell(deed(1, { kind: "file.teleport", detail: {} })).title).toBe("file.teleport");
    expect(tell(deed(1, { detail: { count: "three" } })).title).toBe("Moved 0 items to the library root");
  });

  test("an object is offered only while the library has it", () => {
    const forgot = deed(1, { kind: "object.forget", detail: { object: "7" } });
    expect(objectOf(forgot)).toBeUndefined();
    expect(objectOf({ ...forgot, undone: 5 })).toBe("7");
    expect(objectOf(deed(1, { kind: "object.create", detail: { object: "7" }, undone: 5 }))).toBeUndefined();
  });
});

describe("what comes next", () => {
  test("undoing goes back one at a time, and doing again comes forward the same way", () => {
    const [first, second] = [deed(1), deed(2)];
    expect(nextToUndo([second, first])).toBe(second);
    const undone = [
      { ...second, undone: 9000 },
      { ...first, undone: 9001 },
    ];
    expect(nextToUndo(undone)).toBeUndefined();
    expect(nextToRedo(undone)?.id).toBe(1);
  });

  test("something new ends what could be done again", () => {
    expect(nextToRedo([deed(3), deed(2, { undone: 2500 })])).toBeUndefined();
    expect(nextToRedo([deed(2, { undone: 2500 }), deed(1)])?.id).toBe(2);
  });
});

describe("undoing", () => {
  test("three presses undo three, in order, however fast they come", async () => {
    const { app, flipped } = journal(deed(1), deed(2), deed(3));
    const { deeds, reports, changed } = use(app);
    deeds.undo();
    deeds.undo();
    deeds.undo();
    deeds.undo();
    await waitFor(() => expect(reports.at(-1)?.title).toBe("There is nothing to undo"));
    expect(flipped()).toEqual([3, 2, 1]);
    expect(changed).toHaveBeenCalledTimes(3);
    expect(reports[0]).toMatchObject({ title: "Undone: Moved a.zip to Hats", action: { label: "Redo" } });

    deeds.redo();
    await waitFor(() => expect(flipped()).toEqual([3, 2, 1, 1]));
  });

  test("what stands in the way is named", async () => {
    const { app, refuse } = journal(deed(1), deed(2, { kind: "file.rename", detail: { name: "a.zip", to: "b.zip" } }));
    refuse.mockRejectedValueOnce({ kind: "changed_since", detail: 2 });
    const { deeds, reports, changed } = use(app);
    await deeds.flip(deed(1));
    expect(reports[0]).toMatchObject({ tone: "critical", detail: "“Renamed a.zip to b.zip” came after it. Undo that first." });
    expect(changed).not.toHaveBeenCalled();
  });

  test("a report offers to undo only the deed it tells of", async () => {
    const { app, flipped } = journal(deed(4));
    const { deeds } = use(app);
    const said: Report = { tone: "success", title: "Moved", undo: "file.move" };
    const offered = await deeds.withUndo(said);
    expect(offered.action?.label).toBe("Undo");
    offered.action?.run();
    await waitFor(() => expect(flipped()).toEqual([4]));

    // The newest is now undone, and is of another kind than this one says.
    expect(await deeds.withUndo(said)).toBe(said);
    expect(await deeds.withUndo({ ...said, undo: "term." })).toEqual({ ...said, undo: "term." });
  });
});

describe("the list", () => {
  test("is told by day, and each has its way back", async () => {
    const now = new Date(2026, 11, 25, 12).getTime();
    const hour = 3_600_000;
    const days = byDay([deed(3, { at: now }), deed(2, { at: now - hour }), deed(1, { at: now - 24 * hour })], now);
    expect(days.map(({ day, deeds }) => [day, deeds.length])).toEqual([["Today", 2], ["Yesterday", 1]]);

    const { app } = journal(deed(2, { undone: 5 }), deed(1, { reversible: false }), deed(3, { detail: { name: "a", object: "7", into: "" } }));
    const [onFlip, onOpen] = [vi.fn(() => Promise.resolve()), vi.fn()];
    render(<Activity app={app} generation={0} onFlip={onFlip} onOpen={onOpen} />);
    fireEvent.click(await screen.findByRole("button", { name: "Redo: Moved a.zip to Hats" }));
    expect(onFlip).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
    expect(screen.getByText("Too large to undo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Moved a to the library root" }));
    expect(onOpen).toHaveBeenCalledWith("7");
  });
});
