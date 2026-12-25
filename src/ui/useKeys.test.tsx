import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { useKeys } from "./useKeys.js";

function show(over: React.ReactNode = null) {
  const keys = { onSearch: vi.fn(), onPalette: vi.fn(), onEscape: vi.fn(), onSelectAll: vi.fn(() => true), onLook: vi.fn(() => true), onUndo: vi.fn(), onRedo: vi.fn() };
  function Window(): React.JSX.Element {
    useKeys(keys);
    return (
      <>
        <input aria-label="name" />
        {over}
      </>
    );
  }
  render(<Window />);
  return keys;
}

describe("keys that work anywhere", () => {
  test("Ctrl A selects what the page holds instead of its text", () => {
    const keys = show();
    // fireEvent answers false when the browser's own handling was prevented.
    expect(fireEvent.keyDown(document.body, { key: "a", ctrlKey: true })).toBe(false);
    expect(keys.onSelectAll).toHaveBeenCalledOnce();
  });

  test("a page with nothing to select leaves Ctrl A to the browser", () => {
    const keys = show();
    keys.onSelectAll.mockReturnValue(false);
    expect(fireEvent.keyDown(document.body, { key: "a", ctrlKey: true })).toBe(true);
  });

  test("what is typed in a box stays in the box", () => {
    const keys = show();
    const box = screen.getByLabelText("name");
    fireEvent.keyDown(box, { key: "a", ctrlKey: true });
    fireEvent.keyDown(box, { key: "/" });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(keys.onSelectAll).not.toHaveBeenCalled();
    expect(keys.onSearch).not.toHaveBeenCalled();
    expect(keys.onEscape).not.toHaveBeenCalled();
  });

  test("Ctrl Z undoes, and with Shift or as Ctrl Y does again", () => {
    const keys = show();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Z", ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(document.body, { key: "y", ctrlKey: true });
    expect(keys.onUndo).toHaveBeenCalledOnce();
    expect(keys.onRedo).toHaveBeenCalledTimes(2);
    // A box has its own undo, for what was typed in it.
    expect(fireEvent.keyDown(screen.getByLabelText("name"), { key: "z", ctrlKey: true })).toBe(true);
    expect(keys.onUndo).toHaveBeenCalledOnce();
  });

  test("the space bar looks at something, or scrolls when there is nothing to look at", () => {
    const keys = show();
    expect(fireEvent.keyDown(document.body, { key: " " })).toBe(false);
    keys.onLook.mockReturnValue(false);
    expect(fireEvent.keyDown(document.body, { key: " " })).toBe(true);
    expect(fireEvent.keyDown(screen.getByLabelText("name"), { key: " " })).toBe(true);
    expect(keys.onLook).toHaveBeenCalledTimes(2);
  });

  test("a dialog keeps Escape and Ctrl A to itself", () => {
    const keys = show(<div role="dialog" />);
    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(keys.onSelectAll).not.toHaveBeenCalled();
    expect(keys.onEscape).not.toHaveBeenCalled();
  });
});
