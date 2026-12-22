/**
 * Running what a person switched on to run by itself.
 *
 * Once the library is open, and again whenever something may have brought in
 * work for it: a scan, an import, an added object, a switch turned on. A run
 * asked for while one is going is folded into one more after it.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { label, t } from "../i18n/index.js";
import type { Api, AppApi } from "../plugin-host/commands.js";
import { runSwitchedOn, type Running } from "./automatic.js";
import type { Report } from "./command.js";
import type { Context } from "./plugins.js";

export interface AutomaticState {
  /** What is running now, in words, or nothing. */
  readonly running: string | undefined;
  /** The library took something in; there may be work. */
  readonly kick: () => void;
}

export function useAutomatic(
  api: Api,
  app: AppApi,
  context: Context | undefined,
  onDone: (report: Report) => void,
): AutomaticState {
  const [tick, setTick] = useState(0);
  const [running, setRunning] = useState<Running | undefined>(undefined);
  const busy = useRef(false);
  const again = useRef(false);
  // Read when a run starts rather than being a reason to start one: the
  // context is a new object after every change to the library.
  const latest = useRef({ context, onDone });
  latest.current = { context, onDone };
  const ready = context !== undefined;
  const kick = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    const held = latest.current.context;
    if (!ready || !held) return;
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    runSwitchedOn(api, app, held.plugins, held.loaded, setRunning)
      .then((outcome) => {
        if (outcome.changed) {
          latest.current.onDone({ tone: "success", title: t("Done automatically"), detail: outcome.said.join(" · ") });
        }
      })
      // Each action's own failure is among what it said. What reaches here is
      // a setting that could not be read, and the next kick reads it again.
      .catch(() => undefined)
      .finally(() => {
        busy.current = false;
        if (again.current) {
          again.current = false;
          kick();
        }
      });
  }, [api, app, ready, tick, kick]);

  if (!running) return { running: undefined, kick };
  const progress = running.total > 0 ? ` ${running.done}/${running.total}` : "";
  return { running: `${label(running.action)}${progress}`, kick };
}
