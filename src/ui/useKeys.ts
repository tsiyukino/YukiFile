/** The keys that work anywhere in the window. */

import { useEffect, useRef } from "react";

export interface Keys {
  /** "/": find the search box. */
  readonly onSearch: () => void;
  /** Ctrl K, or Cmd K. */
  readonly onPalette: () => void;
  /** Ctrl A, or Cmd A, outside anything typed in. False leaves it to the browser. */
  readonly onSelectAll: () => boolean;
  /** Ctrl Z, or Cmd Z, outside anything typed in. */
  readonly onUndo: () => void;
  /** The same with Shift, or Ctrl Y. */
  readonly onRedo: () => void;
  /** The space bar, outside anything typed in. False leaves it to the browser. */
  readonly onLook: () => boolean;
  /** Escape, when nothing on screen has a use for it. */
  readonly onEscape: () => void;
}

/** True when a key press is being typed into something. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** True while a dialog or a menu is up, which has its own use for the keys. */
function overlaid(): boolean {
  return document.querySelector("[role=dialog], [role=alertdialog], [role=menu]") !== null;
}

export function useKeys(keys: Keys): void {
  const latest = useRef(keys);
  latest.current = keys;

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const held = event.ctrlKey || event.metaKey;
      if (held && event.key.toLowerCase() === "k") {
        event.preventDefault();
        latest.current.onPalette();
      } else if (event.key === "/" && !held && !typing(event.target)) {
        event.preventDefault();
        latest.current.onSearch();
      } else if (held && event.key.toLowerCase() === "a" && !typing(event.target) && !overlaid()) {
        if (latest.current.onSelectAll()) event.preventDefault();
      } else if (held && ["z", "y"].includes(event.key.toLowerCase()) && !typing(event.target) && !overlaid()) {
        event.preventDefault();
        if (event.shiftKey || event.key.toLowerCase() === "y") latest.current.onRedo();
        else latest.current.onUndo();
      } else if (event.key === " " && !held && !typing(event.target) && !overlaid()) {
        if (latest.current.onLook()) event.preventDefault();
      } else if (event.key === "Escape" && !typing(event.target) && !overlaid()) {
        latest.current.onEscape();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
