/**
 * Everything that can be done to one object, as commands.
 *
 * What plugins offer on it, what the desktop can do with its files, and
 * letting go of it. The object's page, the menu on its card and the command
 * palette all draw this list.
 */

import {
  FileSymlinkFileIcon,
  LinkExternalIcon,
  FileDirectoryOpenFillIcon,
  PencilIcon,
  PlayIcon,
  TrashIcon,
  UnlinkIcon,
} from "@primer/octicons-react";

import { label, pluginName, t, tn } from "../i18n/index.js";
import type { Api, AppApi, FlatObject, ObjectId } from "../plugin-host/commands.js";
import type { Loaded } from "../plugin-host/loader.js";
import { objectAction, type ActionResult } from "../plugin-host/panel.js";
import { pressedApiFor } from "../plugin-host/press.js";
import { actionsFor, type Mount } from "../plugin-host/slots.js";
import type { Manifest } from "../plugin-host/types.js";
import type { Command } from "./command.js";
import { moveFiles, openFile, recycleFiles, renameFile, revealFile, unpackCommands, type FileWork } from "./fileWork.js";
import { describe } from "./problem.js";

export interface ObjectWork extends FileWork {
  readonly api: Api;
  readonly plugins: readonly Manifest[];
  readonly loaded: readonly Loaded[];
  readonly mounts: readonly Mount[];
  /** The object is no longer in the library. */
  readonly onGone: (id: ObjectId) => void;
}

/** One action a plugin offers on an object, ready to run. */
export interface ObjectAct {
  readonly plugin: Manifest;
  readonly action: string;
  readonly property: string;
  readonly instance: number;
  readonly run: () => Promise<ActionResult>;
}

/**
 * The actions plugins offer on an object, in mount order.
 *
 * Each carries the network for the hosts its manifest named: the press is
 * what lends it. One whose module did not load is left out rather than drawn
 * as a button that fails -- the plugin's panel already says it is missing.
 */
export function actsOn(object: FlatObject, work: Pick<ObjectWork, "api" | "app" | "plugins" | "loaded" | "mounts">): ObjectAct[] {
  return actionsFor(work.plugins, object.carries, work.mounts).flatMap((offered) => {
    const plugin = work.plugins.find((candidate) => candidate.id === offered.plugin);
    const specifier = plugin?.contributes?.action_module;
    const modules = work.loaded.find((entry) => entry.manifest.id === offered.plugin)?.modules;
    const run = specifier ? objectAction(modules?.get(specifier)) : undefined;
    if (!plugin || !run) return [];
    const { property, instance, value: action } = offered;
    const api = pressedApiFor(work.api, work.app, plugin.contributes ?? {});
    return [{ plugin, action, property, instance, run: () => run({ api, action, objectId: object.id, property, instance }) }];
  });
}

/** Let the library forget an object, once the person is sure. */
export async function forgetObject(work: ObjectWork, id: ObjectId, name: string): Promise<void> {
  const sure = await work.ask.confirm({
    title: t("Forget {name}?", { name }),
    body: t(
      "The library forgets what it recorded about this object: its properties, its values and where it sits. The files on disk are untouched.",
    ),
    action: t("Forget"),
    danger: true,
  });
  if (!sure) return;
  try {
    await work.app.objectForget(id);
    work.onReport({ tone: "success", title: t("Forgot {name}", { name }), undo: "object.forget" });
    work.onGone(id);
  } catch (error: unknown) {
    work.onReport({ tone: "critical", title: t("{name} was not forgotten", { name }), detail: describe(error) });
  }
}

/** Let the library forget several objects, once the person is sure. */
export async function forgetObjects(work: Omit<ObjectWork, "onGone">, ids: readonly ObjectId[]): Promise<boolean> {
  const sure = await work.ask.confirm({
    title: tn(ids.length, "Forget 1 entry?", "Forget {n} entries?"),
    body: t("The library forgets what it recorded about them. Any files stay where they are."),
    action: t("Forget"),
    danger: true,
  });
  if (!sure) return false;
  try {
    const gone = await work.app.objectsForget(ids);
    work.onReport({ tone: "success", title: tn(gone, "Forgot 1 entry", "Forgot {n} entries"), undo: "objects.forget" });
    work.onChanged();
    return true;
  } catch (error: unknown) {
    work.onReport({ tone: "critical", title: t("Nothing was changed"), detail: describe(error) });
    return false;
  }
}

/** What the desktop can do with an object's files, and letting go of it. */
export function fileCommands(object: FlatObject, name: string, work: ObjectWork): Command[] {
  const [first] = object.locations;
  const commands: Command[] = [];
  if (first) {
    commands.push(
      {
        key: "open",
        group: "open",
        label: first.kind === "folder" ? t("Open folder") : t("Open file"),
        icon: first.kind === "folder" ? FileDirectoryOpenFillIcon : LinkExternalIcon,
        run: () => void openFile(work, first.path),
      },
      {
        key: "reveal",
        group: "open",
        label: t("Show in file manager"),
        icon: FileSymlinkFileIcon,
        run: () => void revealFile(work, first.path),
      },
      {
        key: "rename",
        group: "change",
        label: t("Rename on disk…"),
        icon: PencilIcon,
        run: () => void renameFile(work, first.path),
      },
      {
        key: "move",
        group: "change",
        label: t("Move to…"),
        icon: FileSymlinkFileIcon,
        run: () => void moveFiles(work, [first.path]),
      },
      ...unpackCommands(work, object.locations.map((location) => location.path)),
      {
        key: "recycle",
        group: "remove",
        label: t("Move to recycle bin…"),
        icon: TrashIcon,
        danger: true,
        run: () =>
          void recycleFiles(work, object.locations.map((location) => location.path)).then((gone) => {
            if (gone) work.onGone(object.id);
          }),
      },
    );
  }
  commands.push({
    key: "forget",
    group: "remove",
    label: t("Forget…"),
    detail: t("Keep the files, drop what the library knows"),
    icon: UnlinkIcon,
    danger: true,
    run: () => void forgetObject(work, object.id, name),
  });
  return commands;
}

/** Plugins' actions as commands that report what they did. */
export function pluginCommands(object: FlatObject, work: ObjectWork): Command[] {
  return actsOn(object, work).map((act) => ({
    key: `${act.plugin.id}:${act.action}:${act.property}#${act.instance}`,
    group: "plugins",
    label: label(act.action),
    detail: pluginName(act.plugin),
    icon: PlayIcon,
    run: () => {
      work.onReport({ tone: "info", title: t("Running {what}…", { what: label(act.action) }) });
      act
        .run()
        .then((outcome) => {
          work.onReport({ tone: "success", title: t("{what} finished", { what: label(act.action) }), detail: outcome.summary, undo: outcome.changed ? "import.propose" : undefined });
          if (outcome.changed) work.onChanged();
        })
        .catch((error: unknown) =>
          work.onReport({ tone: "critical", title: t("{what} failed", { what: label(act.action) }), detail: describe(error) }),
        );
    },
  }));
}
