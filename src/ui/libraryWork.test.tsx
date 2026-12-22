import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, AppApi } from "../plugin-host/commands.js";
import type { Loaded } from "../plugin-host/loader.js";
import type { Manifest } from "../plugin-host/types.js";
import type { Dialogs } from "./desktop.js";
import { libraryActionsOf, useLibraryWork } from "./libraryWork.js";

const scanner: Manifest = {
  id: "vrc",
  contributes: { library_actions: ["scan products"], library_action_module: "./action" },
};

function show(run: () => Promise<{ summary: string; changed: boolean }>, loads = true) {
  const runLibraryAction = vi.fn(run);
  const loaded: Loaded[] = loads
    ? [{ manifest: scanner, modules: new Map([["./action", { runLibraryAction }]]), failures: [] }]
    : [];
  const onReport = vi.fn();
  const onChanged = vi.fn();
  // Object 1 was there; 2, with a picture beside it, is there once the action ran.
  const api = {
    pathList: async () => (runLibraryAction.mock.calls.length === 0 ? ["1"] : ["1", "2"]).map((object) => ({ object, path: object })),
    objectQuery: async () => ({ ids: ["1", "2"], total: 2 }),
    objectSummaries: async () => ["1", "2"].map((id) => ({ id, name: id, path: id, kind: "folder", cover: null })),
    objectFlat: async (id: string) => ({ id, locations: [{ path: id, kind: "folder", size: null }] }),
    fsWalk: async () => [{ path: "cover.png", kind: "file", size: 9, mtime: null }],
  };
  const coverSet = vi.fn(async () => undefined);
  function Buttons(): React.JSX.Element {
    const work = useLibraryWork({
      api: api as unknown as Api,
      app: { coverSet } as unknown as AppApi,
      dialogs: {} as Dialogs,
      plugins: [scanner],
      loaded,
      onReport,
      onChanged,
    });
    return (
      <>
        {work.commands.map((command) => (
          <button key={command.key} disabled={command.disabled} onClick={command.run}>
            {command.label}
          </button>
        ))}
      </>
    );
  }
  render(<Buttons />);
  return { runLibraryAction, onReport, onChanged, coverSet };
}

describe("what can be done to the library", () => {
  test("every plugin's library actions are there", () => {
    expect(libraryActionsOf([scanner, { id: "quiet" }])).toEqual([{ plugin: scanner, action: "scan products" }]);
  });

  test("runs a plugin's action, reports what it said, and re-reads when it changed something", async () => {
    const { runLibraryAction, onReport, onChanged } = show(async () => ({ summary: "174 products", changed: true }));
    fireEvent.click(screen.getByText("Scan products"));
    await waitFor(() => expect(onReport).toHaveBeenLastCalledWith(expect.objectContaining({ tone: "success" })));
    expect(onChanged).toHaveBeenCalled();
    expect(runLibraryAction).toHaveBeenCalledWith(expect.objectContaining({ action: "scan products" }));
    expect(onReport).toHaveBeenLastCalledWith(
      expect.objectContaining({ tone: "success", title: "Scan products finished", detail: "174 products, 1 cover found" }),
    );
  });

  test("what an action added gets a cover, and nothing else is looked through", async () => {
    const { coverSet } = show(async () => ({ summary: "1 added", changed: true }));
    fireEvent.click(screen.getByText("Scan products"));
    await waitFor(() => expect(coverSet).toHaveBeenCalled());
    expect(coverSet.mock.calls).toEqual([["2", { from: "file", path: "2/cover.png" }, true]]);
  });

  test("a failing action is reported, not swallowed", async () => {
    const { onReport, onChanged } = show(async () => {
      throw new Error("the disk is gone");
    });
    fireEvent.click(screen.getByText("Scan products"));
    await waitFor(() =>
      expect(onReport).toHaveBeenLastCalledWith(expect.objectContaining({ tone: "critical", detail: "the disk is gone" })),
    );
    expect(onChanged).not.toHaveBeenCalled();
  });

  test("one whose module did not load says which plugin", () => {
    const { onReport } = show(async () => ({ summary: "", changed: false }), false);
    fireEvent.click(screen.getByText("Scan products"));
    expect(onReport).toHaveBeenCalledWith(expect.objectContaining({ tone: "critical", detail: "vrc could not be loaded" }));
  });

  test("one thing runs at a time", async () => {
    let finish: (value: { summary: string; changed: boolean }) => void = () => undefined;
    const { runLibraryAction } = show(() => new Promise((resolve) => (finish = resolve)));
    fireEvent.click(screen.getByText("Scan products"));
    expect((screen.getByText("Rescan disk…") as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(runLibraryAction).toHaveBeenCalled());
    finish({ summary: "", changed: false });
    await waitFor(() => expect((screen.getByText("Rescan disk…") as HTMLButtonElement).disabled).toBe(false));
  });
});
