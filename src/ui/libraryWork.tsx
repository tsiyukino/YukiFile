/**
 * What can be done to the library as a whole.
 *
 * The plugins' library actions (a scan is the usual one), the shell's own
 * rescan and cover hunt, and the library in and out of a file. A hook rather
 * than a menu, because the menu, the command palette and the Tidy page all
 * offer the same work, and only one of it may run at a time.
 *
 * # Scanning lives in the plugins
 *
 * Deciding what counts as an object is domain knowledge, and the core has
 * none. A folder library, a VRChat library and a library of papers give three
 * different answers, so the answer arrives as a plugin.
 */

import { Dialog } from "@primer/react";
import { DownloadIcon, ImageIcon, PlayIcon, SyncIcon, UploadIcon } from "@primer/octicons-react";
import { useState } from "react";

import { label, pluginName, t, tn, word } from "../i18n/index.js";
import type { Api, AppApi, ObjectId } from "../plugin-host/commands.js";
import type { Loaded } from "../plugin-host/loader.js";
import { libraryAction } from "../plugin-host/panel.js";
import { pressedApiFor } from "../plugin-host/press.js";
import type { Manifest } from "../plugin-host/types.js";
import { findCovers } from "./coverHunt.js";
import type { Command, Report } from "./command.js";
import type { Dialogs } from "./desktop.js";
import { FindCovers } from "./FindCovers.js";
import { describe } from "./problem.js";
import { Rescan } from "./Rescan.js";
import { exportLibrary, importDocument, type Transferred } from "./transfer.js";

/** Every library action the installed plugins offer. */
export function libraryActionsOf(plugins: readonly Manifest[]): Array<{ plugin: Manifest; action: string }> {
  return plugins.flatMap((plugin) => (plugin.contributes?.library_actions ?? []).map((action) => ({ plugin, action })));
}

export interface LibraryWorkProps {
  readonly api: Api;
  readonly app: AppApi;
  readonly dialogs: Dialogs;
  readonly plugins: readonly Manifest[];
  readonly loaded: readonly Loaded[];
  /** Something finished, or started; say so. */
  readonly onReport: (report: Report | undefined) => void;
  /** The library changed: re-read it. */
  readonly onChanged: () => void;
}

export interface LibraryWork {
  readonly commands: readonly Command[];
  /** Each plugin's first action, the one that fills an empty library. */
  readonly offers: readonly Command[];
  /** What is running, in words, or nothing. */
  readonly running: string | undefined;
  /** The dialogs this work opens. Drawn once, by the shell. */
  readonly element: React.JSX.Element;
}

export function useLibraryWork(props: LibraryWorkProps): LibraryWork {
  const { api, app, dialogs, plugins, loaded, onReport, onChanged } = props;
  const [running, setRunning] = useState<string | undefined>(undefined);
  const [open, setOpen] = useState<"rescan" | "covers" | undefined>(undefined);

  const work = (name: string, run: () => Promise<Report & { readonly changed: boolean } | undefined>): void => {
    setRunning(name);
    run()
      .then((done) => {
        onReport(done);
        if (done?.changed) onChanged();
      })
      .catch((error: unknown) =>
        onReport({ tone: "critical", title: t("{what} failed", { what: name }), detail: describe(error) }),
      )
      .finally(() => setRunning(undefined));
  };

  const objectsNow = async (): Promise<Set<ObjectId>> => new Set((await api.pathList()).map((known) => known.object));

  /** Pictures for what an action just added, so a first scan is not a wall of folders. */
  const coverNew = async (before: ReadonlySet<ObjectId>): Promise<number> => {
    const added = new Set([...(await objectsNow())].filter((id) => !before.has(id)));
    if (added.size === 0) return 0;
    onChanged();
    const { found } = await findCovers(api, app, {
      among: added,
      packages: true,
      stopped: () => false,
      onProgress: ({ done, total }) => setRunning(`${t("Finding covers")} ${done}/${total}`),
    });
    return found;
  };

  const runPlugin = (plugin: Manifest, action: string): void => {
    const name = label(action);
    const specifier = plugin.contributes?.library_action_module;
    const owner = loaded.find((entry) => entry.manifest.id === plugin.id);
    const run = specifier ? libraryAction(owner?.modules.get(specifier)) : undefined;
    if (!run) {
      onReport({
        tone: "critical",
        title: t("{what} could not start", { what: name }),
        detail: t("{plugin} could not be loaded", { plugin: pluginName(plugin) }),
      });
      return;
    }
    onReport(undefined);
    work(name, async () => {
      const before = await objectsNow();
      // The press lends the plugin the network, for the hosts it named.
      const outcome = await run({
        api: pressedApiFor(api, app, plugin.contributes ?? {}),
        action,
        progress: (done, total) => setRunning(total > 0 ? `${name} ${done}/${total}` : name),
      });
      const covers = outcome.changed ? await coverNew(before) : 0;
      return {
        tone: "success",
        title: t("{what} finished", { what: name }),
        detail: covers > 0 ? `${outcome.summary}, ${tn(covers, "{n} cover found", "{n} covers found")}` : outcome.summary,
        changed: outcome.changed,
        undo: outcome.changed ? "import.propose" : undefined,
      };
    });
  };

  const transfer = (name: string, run: () => Promise<Transferred | undefined>): void =>
    work(name, async () => {
      const done = await run();
      return done && {
        tone: "success",
        title: done.line,
        changed: done.changed,
        undo: done.changed ? "library.import.file" : undefined,
      };
    });

  const busy = running !== undefined;
  const commands: Command[] = [
    ...libraryActionsOf(plugins).map(({ plugin, action }) => ({
      key: `${plugin.id}:${action}`,
      group: "plugins",
      label: label(action),
      detail: pluginName(plugin),
      about: plugin.description && word(plugin.description),
      icon: PlayIcon,
      disabled: busy,
      run: () => runPlugin(plugin, action),
    })),
    {
      key: "rescan",
      group: "library",
      label: t("Rescan disk…"),
      detail: t("Bring locations back in line with the disk"),
      icon: SyncIcon,
      disabled: busy,
      run: () => setOpen("rescan"),
    },
    {
      key: "covers",
      group: "covers",
      label: t("Find covers…"),
      detail: t("A picture from inside everything that has none yet"),
      icon: ImageIcon,
      disabled: busy,
      run: () => setOpen("covers"),
    },
    {
      key: "import",
      group: "file",
      label: t("Import from file…"),
      icon: DownloadIcon,
      disabled: busy,
      run: () => transfer(t("Import"), () => importDocument(app, dialogs)),
    },
    {
      key: "export",
      group: "file",
      label: t("Export to file…"),
      icon: UploadIcon,
      disabled: busy,
      run: () => transfer(t("Export"), () => exportLibrary(app, dialogs)),
    },
  ];

  const first = new Set(plugins.map((plugin) => `${plugin.id}:${plugin.contributes?.library_actions?.[0]}`));
  return {
    commands,
    offers: commands.filter((command) => first.has(command.key)),
    running,
    element: (
      <>
        {open === "covers" && <FindCovers api={api} app={app} onClose={() => setOpen(undefined)} onChanged={onChanged} />}
        {open === "rescan" && (
          <Dialog title={t("Rescan disk")} width="large" onClose={() => setOpen(undefined)}>
            <Rescan app={app} onChanged={onChanged} />
          </Dialog>
        )}
      </>
    ),
  };
}
