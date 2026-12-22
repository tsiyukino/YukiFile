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
  function Buttons(): React.JSX.Element {
    const work = useLibraryWork({
      api: {} as Api,
      app: {} as AppApi,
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
  return { runLibraryAction, onReport, onChanged };
}

describe("what can be done to the library", () => {
  test("every plugin's library actions are there", () => {
    expect(libraryActionsOf([scanner, { id: "quiet" }])).toEqual([{ plugin: scanner, action: "scan products" }]);
  });

  test("runs a plugin's action, reports what it said, and re-reads when it changed something", async () => {
    const { runLibraryAction, onReport, onChanged } = show(async () => ({ summary: "174 products", changed: true }));
    fireEvent.click(screen.getByText("Scan products"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(runLibraryAction).toHaveBeenCalledWith(expect.objectContaining({ action: "scan products" }));
    expect(onReport).toHaveBeenLastCalledWith(
      expect.objectContaining({ tone: "success", title: "Scan products finished", detail: "174 products" }),
    );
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
    show(() => new Promise((resolve) => (finish = resolve)));
    fireEvent.click(screen.getByText("Scan products"));
    expect((screen.getByText("Rescan disk…") as HTMLButtonElement).disabled).toBe(true);
    finish({ summary: "", changed: false });
    await waitFor(() => expect((screen.getByText("Rescan disk…") as HTMLButtonElement).disabled).toBe(false));
  });
});
