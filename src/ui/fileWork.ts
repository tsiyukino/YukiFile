/**
 * Doing things to files: the question, the command, and what to say after.
 *
 * Used by the Files page, by an object's page and by the menus, so renaming
 * asks and reports the same wherever it was started. Each resolves when the
 * work is over; a refusal is reported, never thrown, because nothing that
 * starts one has anywhere better to put it.
 */

import { EyeIcon, FileZipIcon } from "@primer/octicons-react";

import { t, tn } from "../i18n/index.js";
import type { AppApi, Download } from "../plugin-host/commands.js";
import { nameOf } from "./add.js";
import type { Ask } from "./ask.js";
import type { Command, Report } from "./command.js";
import type { Habits } from "./downloads.js";
import { describe } from "./problem.js";

export interface FileWork {
  readonly app: AppApi;
  readonly ask: Ask;
  readonly onReport: (report: Report) => void;
  /** Files changed, and maybe what the library knows of them. */
  readonly onChanged: () => void;
  /** Extensions that are archives, by the plugins' word. */
  readonly archives: readonly string[];
  /** Look at something without going to it, by its `data-look`. */
  readonly look?: ((key: string) => void) | undefined;
}

/** The quick look, where the window offers one. */
export function lookCommands({ look }: FileWork, key: string): Command[] {
  if (!look) return [];
  return [{ key: "look", group: "open", label: t("Quick look"), detail: t("Or press the space bar"), icon: EyeIcon, run: () => look(key) }];
}

/** Whether a file is an archive something here can unpack. */
export function isArchive(work: Pick<FileWork, "archives">, path: string): boolean {
  const dot = path.lastIndexOf(".");
  return dot > path.lastIndexOf("/") && work.archives.includes(path.slice(dot + 1).toLowerCase());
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

/**
 * Several commands that are one thing to whoever pressed the button, so that
 * one Ctrl Z takes back all of it. Told as the last deed of this kind.
 */
async function asOne<T>(work: FileWork, kind: string, run: () => Promise<T>): Promise<T> {
  const since = (await work.app.deedList(null, 1))[0]?.id ?? 0;
  try {
    return await run();
  } finally {
    // What was done is done whether or not it could be made one.
    await work.app.deedGather(since, kind).catch(() => undefined);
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

export interface Recycling {
  /** What the question says will happen, when it is not the usual. */
  readonly body?: string;
  /** Done once the person is sure, before anything goes. */
  readonly before?: () => Promise<void>;
}

export function recycleFiles(work: FileWork, paths: readonly string[], { body, before }: Recycling = {}): Promise<boolean> {
  return attempt(work, "file.recycle", t("Not everything reached the recycle bin"), async () => {
    const [only] = paths;
    const sure = await work.ask.confirm({
      title:
        paths.length === 1 && only !== undefined
          ? t("Move {name} to the recycle bin?", { name: nameOf(only) })
          : t("Move {n} items to the recycle bin?", { n: paths.length }),
      body:
        body ??
        t(
          "The files leave the library and can be restored from the recycle bin. What the library recorded about them is forgotten.",
        ),
      action: t("Move to recycle bin"),
      danger: true,
    });
    if (!sure) return undefined;
    const recycle = (): Promise<{ readonly recycled: number }> => work.app.fileRecycle(paths, true);
    const { recycled } = before
      ? await asOne(work, "file.recycle", () => before().then(recycle))
      : await recycle();
    return tn(recycled, "1 item moved to the recycle bin", "{n} items moved to the recycle bin");
  });
}

/** Bring downloads in the way a person likes it, archives and all. */
export async function bringDownloads(work: FileWork, items: readonly Download[], habits: Habits): Promise<boolean> {
  const { into, copy, archives, then } = habits;
  const folder = into === "" ? t("the library root") : into;
  const bring = async (): Promise<string> => {
    const landed = await work.app.fileBring(items.map((item) => item.path), into, copy ? "copy" : "move");
    const packed = archives === "keep" ? [] : landed.filter((path) => isArchive(work, path));
    // An archive is said to be one thing before it is two places, or it and
    // the folder that comes out would each become an entry of their own.
    const recorded = then === "entry" ? landed : archives === "unpack" ? packed : [];
    for (const path of recorded) {
      await work.app.objectCreate({ paths: [{ path, kind: items[landed.indexOf(path)]?.kind ?? "file" }] });
    }
    const failed = packed.length > 0 ? (await work.app.archiveUnpack(packed, archives === "swap")).failed : [];
    const title = tn(landed.length, "1 item brought into {folder}", "{n} items brought into {folder}", { folder });
    if (failed.length === 0) return title;
    throw new Error(failed.map(([path, why]) => `${nameOf(path)}: ${describe(why)}`).join("\n"));
  };
  return attempt(work, "file.bring", t("Not everything was brought in"), () => asOne(work, "file.bring", bring));
}

/** Unpack archives beside themselves, and with `discard` recycle them after. */
export async function unpackFiles(work: FileWork, paths: readonly string[], discard: boolean): Promise<boolean> {
  const [only] = paths;
  if (only === undefined) return false;
  work.onReport({
    tone: "info",
    title: paths.length === 1 ? t("Unpacking {name}…", { name: nameOf(only) }) : t("Unpacking {n} archives…", { n: paths.length }),
  });
  try {
    const { folders, failed } = await work.app.archiveUnpack(paths, discard);
    const why = failed.map(([path, error]) => `${nameOf(path)}: ${describe(error)}`).join("\n");
    if (folders.length > 0) work.onChanged();
    if (folders.length === 0) {
      work.onReport({ tone: "critical", title: t("Nothing was unpacked"), detail: why });
      return false;
    }
    work.onReport({
      tone: failed.length > 0 ? "warning" : "success",
      title:
        folders.length === 1 && folders[0] !== undefined
          ? t("Unpacked to {folder}", { folder: folders[0] })
          : tn(folders.length, "Unpacked 1 archive", "Unpacked {n} archives"),
      detail: why === "" ? undefined : why,
      undo: "archive.unpack",
    });
    return true;
  } catch (error: unknown) {
    work.onReport({ tone: "critical", title: t("Nothing was unpacked"), detail: describe(error) });
    return false;
  }
}

/** Unpacking as commands, for whichever of these are archives. */
export function unpackCommands(work: FileWork, paths: readonly string[]): Command[] {
  const archives = paths.filter((path) => isArchive(work, path));
  if (archives.length === 0) return [];
  return [
    {
      key: "unpack",
      group: "unpack",
      label: archives.length === 1 ? t("Unpack here") : t("Unpack {n} archives here", { n: archives.length }),
      icon: FileZipIcon,
      run: () => void unpackFiles(work, archives, false),
    },
    {
      key: "unpack-recycle",
      group: "unpack",
      label: t("Unpack and recycle the archive"),
      icon: FileZipIcon,
      run: () => void unpackFiles(work, archives, true),
    },
  ];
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
