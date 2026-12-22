/**
 * Files dragged onto the window from outside it.
 *
 * Says what letting go will do while they hover, and hands the paths over
 * when they land.
 */

import { UploadIcon } from "@primer/octicons-react";
import { useEffect, useRef, useState } from "react";

import { t, tn } from "../i18n/index.js";
import type { Drop } from "./desktop.js";

export type DropSource = (hear: (drop: Drop) => void) => Promise<() => void>;

export function useDrop(source: DropSource, onDrop: (paths: readonly string[]) => void): React.JSX.Element | null {
  const [over, setOver] = useState<number | undefined>(undefined);
  const latest = useRef(onDrop);
  latest.current = onDrop;

  useEffect(() => {
    let stop: (() => void) | undefined;
    let live = true;
    source((drop) => {
      setOver(drop.kind === "over" ? drop.count : undefined);
      if (drop.kind === "drop" && drop.paths.length > 0) latest.current(drop.paths);
    })
      .then((off) => {
        if (live) stop = off;
        else off();
      })
      // Without it files are brought in with the buttons on the Files page.
      .catch(() => undefined);
    return () => {
      live = false;
      stop?.();
    };
  }, [source]);

  if (over === undefined) return null;
  return (
    <div className="yk-drop" role="status">
      <div className="yk-drop-box">
        <UploadIcon size={24} />
        <strong>{tn(over, "Drop to bring 1 item in", "Drop to bring {n} items in")}</strong>
        <span className="yk-muted">{t("They are copied. The originals stay where they are.")}</span>
      </div>
    </div>
  );
}
