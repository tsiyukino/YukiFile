/** The keys that work anywhere in the window. */

import { useEffect, useRef } from "react";

export interface Keys {
  /** "/": find the search box. */
  readonly onSearch: () => void;
  /** Ctrl K, or Cmd K. */
  readonly onPalette: () => void;
  /** Escape, when nothing on screen has a use for it. */
  readonly onEscape: () => void;
}

/** True when a key press is being typed into something. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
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
      } else if (event.key === "Escape" && !typing(event.target) && !document.querySelector("[role=dialog], [role=menu]")) {
        latest.current.onEscape();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
