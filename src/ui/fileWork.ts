/**
 * Doing things to files: the question, the command, and what to say after.
 *
 * Used by the Files page, by an object's page and by the menus, so renaming
 * asks and reports the same wherever it was started. Each resolves when the
 * work is over; a refusal is reported, never thrown, because nothing that
 * starts one has anywhere better to put it.
 */

import { t, tn } from "../i18n/index.js";
import type { AppApi } from "../plugin-host/commands.js";
import { nameOf } from "./add.js";
import type { Ask } from "./ask.js";
import type { Report } from "./command.js";
import { describe } from "./problem.js";

export interface FileWork {
  readonly app: AppApi;
  readonly ask: Ask;
  readonly onReport: (report: Report) => void;
  /** Files changed, and maybe what the library knows of them. */
  readonly onChanged: () => void;
}

/**
 * Run it, report what it says, and re-read. An `undefined` did nothing.
 *
 * `deed` is the command it runs, so that the report can offer to undo it.
 */
async function attempt(
  work: FileWork,
  deed: string,
  failed: string,
  run: () => Promise<string | undefined>,
): Promise<boolean> {
  try {
    const title = await run();
    if (title === undefined) return false;
    work.onReport({ tone: "success", title, undo: deed });
    work.onChanged();
    return true;
  } catch (error: unknown) {
    work.onReport({ tone: "critical", title: failed, detail: describe(error) });
    // Files brought in before the one that failed are in.
    work.onChanged();
    return false;
  }
}

/** Open something with the system's program for it. */
export function openFile(work: FileWork, path: string): Promise<void> {
  return work.app
    .fileOpen(path)
    .catch((error: unknown) =>
      work.onReport({ tone: "critical", title: t("{name} could not be opened", { name: nameOf(path) }), detail: describe(error) }),
    );
}

/** Show where something is in the system's file manager. */
export function revealFile(work: FileWork, path: string): Promise<void> {
  return work.app
    .fileReveal(path)
    .catch((error: unknown) =>
      work.onReport({ tone: "critical", title: t("{name} could not be shown", { name: nameOf(path) }), detail: describe(error) }),
    );
}

export function renameFile(work: FileWork, path: string): Promise<boolean> {
  const old = nameOf(path);
  return attempt(work, "file.rename", t("{name} was not renamed", { name: old }), async () => {
    const name = await work.ask.text({
      title: t("Rename {name}", { name: old }),
      label: t("New name"),
      value: old,
      help: t("Renames it on disk. What the library knows about it is kept."),
      action: t("Rename"),
    });
    if (name === undefined || name === old) return undefined;
    await work.app.fileRename(path, name);
    return t("Renamed to {name}", { name });
  });
}

export function moveFiles(work: FileWork, paths: readonly string[]): Promise<boolean> {
  return attempt(work, "file.move", t("Not everything was moved"), async () => {
    const into = await work.ask.folder({
      title: tn(paths.length, "Move 1 item to…", "Move {n} items to…"),
      action: t("Move here"),
    });
    if (into === undefined) return undefined;
    const moved = await work.app.fileMove(paths, into);
    return t("Moved {n} to {folder}", { n: moved.length, folder: into === "" ? t("the library root") : into });
  });
}

export function newFolder(work: FileWork, under: string): Promise<boolean> {
  return attempt(work, "folder.create", t("The folder was not made"), async () => {
    const name = await work.ask.text({ title: t("New folder"), label: t("Name"), action: t("Create") });
    if (name === undefined) return undefined;
    await work.app.folderCreate(under, name);
    return t("Made {name}", { name });
  });
}

export function recycleFiles(work: FileWork, paths: readonly string[]): Promise<boolean> {
  return attempt(work, "file.recycle", t("Not everything reached the recycle bin"), async () => {
    const [only] = paths;
    const sure = await work.ask.confirm({
      title:
        paths.length === 1 && only !== undefined
          ? t("Move {name} to the recycle bin?", { name: nameOf(only) })
          : t("Move {n} items to the recycle bin?", { n: paths.length }),
      body: t(
        "The files leave the library and can be restored from the recycle bin. What the library recorded about them is forgotten.",
      ),
      action: t("Move to recycle bin"),
      danger: true,
    });
    if (!sure) return undefined;
    const { recycled } = await work.app.fileRecycle(paths, true);
    return tn(recycled, "1 item moved to the recycle bin", "{n} items moved to the recycle bin");
  });
}

/** Bring files in from outside, by copying them. */
export function bringFiles(work: FileWork, from: readonly string[], into: string): Promise<boolean> {
  return attempt(work, "file.bring", t("Not everything was brought in"), async () => {
    if (from.length === 0) return undefined;
    const landed = await work.app.fileBring(from, into, "copy");
    return tn(landed.length, "1 item copied into {folder}", "{n} items copied into {folder}", {
      folder: into === "" ? t("the library root") : into,
    });
  });
}
