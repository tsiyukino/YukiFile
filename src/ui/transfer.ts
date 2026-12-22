/**
 * The library in and out of a file.
 *
 * Export writes the whole library as a contract document; import reads one
 * through the same review every import gets, so a document that disagrees
 * with a value somebody chose opens a change set rather than overwriting.
 */

import { t } from "../i18n/index.js";
import type { AppApi } from "../plugin-host/commands.js";
import type { Dialogs } from "./desktop.js";

/** What one transfer did, in a line, and whether the library changed. */
export interface Transferred {
  readonly line: string;
  readonly changed: boolean;
}

/**
 * Write the whole library to where the dialog says.
 *
 * `undefined` when the person closed the dialog: nothing happened, and there
 * is nothing to say about it.
 */
export async function exportLibrary(
  app: AppApi,
  dialogs: Pick<Dialogs, "pickTarget">,
): Promise<Transferred | undefined> {
  const to = await dialogs.pickTarget();
  if (to === null) return undefined;
  const wrote = await app.libraryExportFile(to);
  const parts = [t("{n} objects", { n: wrote.objects }), t("{n} terms", { n: wrote.terms })];
  if (wrote.edges_left_out > 0) {
    parts.push(t("{n} links to objects with no location left out", { n: wrote.edges_left_out }));
  }
  return { line: t("Exported {what}", { what: parts.join(", ") }), changed: false };
}

/** Read a document the dialog names, through the same review every import gets. */
export async function importDocument(
  app: AppApi,
  dialogs: Pick<Dialogs, "pickDocument">,
): Promise<Transferred | undefined> {
  const from = await dialogs.pickDocument();
  if (from === null) return undefined;
  const outcome = await app.libraryImportFile(from);
  const parts = [t("{n} added", { n: outcome.objects_created }), t("{n} written", { n: outcome.written })];
  if (outcome.unchanged > 0) parts.push(t("{n} unchanged", { n: outcome.unchanged }));
  if (outcome.pending !== null) parts.push(t("some need review"));
  return {
    line: t("Imported: {what}", { what: parts.join(", ") }),
    changed: outcome.objects_created > 0 || outcome.written > 0 || outcome.pending !== null,
  };
}
