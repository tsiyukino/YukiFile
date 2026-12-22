import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { useKeys } from "./useKeys.js";

function show(over: React.ReactNode = null) {
  const keys = { onSearch: vi.fn(), onPalette: vi.fn(), onEscape: vi.fn(), onSelectAll: vi.fn(() => true) };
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

  test("a dialog keeps Escape and Ctrl A to itself", () => {
    const keys = show(<div role="dialog" />);
    fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(keys.onSelectAll).not.toHaveBeenCalled();
    expect(keys.onEscape).not.toHaveBeenCalled();
  });
});
