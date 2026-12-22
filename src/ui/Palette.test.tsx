import { FileIcon } from "@primer/octicons-react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api } from "../plugin-host/commands.js";
import type { Command } from "./command.js";
import { commandsMatching, Palette } from "./Palette.js";

const command = (label: string, over: Partial<Command> = {}): Command => ({
  key: label,
  label,
  icon: FileIcon,
  group: "go",
  run: () => undefined,
  ...over,
});

function show(commands: readonly Command[] = []) {
  const api = {
    objectQuery: async () => ({ ids: ["1"], total: 1 }),
    objectSummaries: async () => [{ id: "1", name: "Cinder Maid", path: "Clothing/maid.zip", kind: "file" }],
    termVocabularies: async () => ["avatar"],
    termDetails: async () => [{ id: "mirelle", label: "Mirelle", aliases: ["ミレル"], uses: 3 }],
  } as unknown as Api;
  const calls = { onObject: vi.fn(), onTerm: vi.fn(), onSearch: vi.fn(), onClose: vi.fn() };
  render(<Palette api={api} commands={commands} {...calls} />);
  return { ...calls, box: screen.getByRole("combobox") };
}

describe("the command palette", () => {
  test("offers every command before anything is typed, and Enter runs the marked one", () => {
    const run = vi.fn();
    const { box, onClose } = show([command("Files"), command("Tidy up", { run })]);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(run).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  test("the mark wraps around", () => {
    const run = vi.fn();
    const { box } = show([command("Files"), command("Tidy up", { run })]);
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(run).toHaveBeenCalled();
  });

  test("finds an object by name", async () => {
    const { box, onObject } = show();
    fireEvent.change(box, { target: { value: "maid" } });
    fireEvent.click(await screen.findByText("Cinder Maid"));
    expect(onObject).toHaveBeenCalledWith("1");
  });

  test("finds a name in another script", async () => {
    const { box, onTerm } = show();
    await waitFor(() => {
      fireEvent.change(box, { target: { value: "ミレ" } });
      expect(screen.getByText("Mirelle")).toBeDefined();
    });
    fireEvent.click(screen.getByText("Mirelle"));
    expect(onTerm).toHaveBeenCalledWith({ vocab: "avatar", id: "mirelle" });
  });

  test("the last row searches the library for what was typed", () => {
    const { box, onSearch } = show();
    fireEvent.change(box, { target: { value: " maid " } });
    fireEvent.click(screen.getByText("Show everything matching “maid”"));
    expect(onSearch).toHaveBeenCalledWith("maid");
  });

  test("Escape closes it", () => {
    const { box, onClose } = show();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  test("a command matches on every word, wherever it is said, and not while it cannot run", () => {
    const commands = [command("Scan products", { detail: "VRChat" }), command("Scan", { disabled: true })];
    expect(commandsMatching(commands, "vrc scan").map((c) => c.label)).toEqual(["Scan products"]);
    expect(commandsMatching(commands, "scan").map((c) => c.label)).toEqual(["Scan products"]);
  });
});
