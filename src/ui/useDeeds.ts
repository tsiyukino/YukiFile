/**
 * Undoing and doing again, from the keyboard, a toast or the list.
 *
 * One at a time: a person leaning on Ctrl Z means five things undone in
 * order, not one undone and four refused because the first was still running.
 */

import { useRef } from "react";

import { t } from "../i18n/index.js";
import type { AppApi, Deed } from "../plugin-host/commands.js";
import type { Report } from "./command.js";
import { nextToRedo, nextToUndo, tell, tellsOf } from "./deeds.js";
import { describe } from "./problem.js";

export interface Deeds {
  /** Take back the last thing done. */
  readonly undo: () => void;
  /** Do again what was undone last. */
  readonly redo: () => void;
  /** Undo this one, or do it again. */
  readonly flip: (deed: Deed) => Promise<void>;
  /** The report with a way to take back what it tells of, if there is one. */
  readonly withUndo: (report: Report) => Promise<Report>;
}

/** How far back Ctrl Z looks for something that still stands. */
const REACH = 100;

export function useDeeds(app: AppApi, onReport: (report: Report) => void, onChanged: () => void): Deeds {
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inTurn = (work: () => Promise<void>): Promise<void> => {
    queue.current = queue.current.then(work).catch((error: unknown) =>
      onReport({ tone: "critical", title: t("Nothing was undone"), detail: describe(error) }),
    );
    return queue.current;
  };

  const turn = async (deed: Deed): Promise<void> => {
    const { title } = tell(deed);
    const undoing = deed.undone === null;
    if (!deed.reversible) {
      onReport({ tone: "warning", title: t("{what} cannot be undone", { what: title }), detail: t("It changed too much to be kept.") });
      return;
    }
    try {
      const now = await app.deedFlip(deed.id);
      onReport({
        tone: "info",
        title: undoing ? t("Undone: {what}", { what: title }) : t("Done again: {what}", { what: title }),
        action: { label: undoing ? t("Redo") : t("Undo"), run: () => void flip(now) },
      });
      onChanged();
    } catch (error: unknown) {
      onReport({
        tone: "critical",
        title: undoing ? t("Not undone: {what}", { what: title }) : t("Not done again: {what}", { what: title }),
        detail: (await laterThan(app, error)) ?? describe(error),
      });
    }
  };
  const flip = (deed: Deed): Promise<void> => inTurn(() => turn(deed));

  const next = (choose: (deeds: readonly Deed[]) => Deed | undefined, none: () => string): void =>
    void inTurn(async () => {
      const deed = choose(await app.deedList(null, REACH));
      if (deed) await turn(deed);
      else onReport({ tone: "info", title: none() });
    });

  return {
    undo: () => next(nextToUndo, () => t("There is nothing to undo")),
    redo: () => next(nextToRedo, () => t("There is nothing to do again")),
    flip,
    withUndo: async (report) => {
      const { undo } = report;
      if (undo === undefined) return report;
      const [deed] = await app.deedList(null, 1);
      return tellsOf(undo, deed) ? { ...report, action: { label: t("Undo"), run: () => void flip(deed) } } : report;
    },
  };
}

/** What stands in the way, by name: the refusal says which later deed it was. */
async function laterThan(app: AppApi, error: unknown): Promise<string | undefined> {
  const refusal = error as { readonly kind?: unknown; readonly detail?: unknown } | null;
  if (refusal?.kind !== "changed_since" || typeof refusal.detail !== "number") return undefined;
  const [later] = await app.deedList(refusal.detail + 1, 1);
  return later?.id === refusal.detail ? t("“{what}” came after it. Undo that first.", { what: tell(later).title }) : undefined;
}
