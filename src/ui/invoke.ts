/**
 * The one place that talks to Tauri.
 *
 * `plugin-host/commands.ts` takes an {@link Invoke} rather than importing
 * Tauri, so that panels and the host can be tested without a running app.
 * That injection needs exactly one supplier, and this is it.
 *
 * Keeping it in a file of its own is what makes the rule checkable: an import
 * of `@tauri-apps/api` anywhere else is visible in a diff, and there is no
 * reason for a second one.
 */

import { convertFileSrc, invoke as tauriInvoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open, save } from "@tauri-apps/plugin-dialog";
import { error } from "@tauri-apps/plugin-log";

import { t } from "../i18n/index.js";
import type { Invoke } from "../plugin-host/commands.js";
import type { Dialogs, Drop } from "./desktop.js";

/**
 * Call a command in the Rust bridge.
 *
 * Errors arrive as the serialised `BridgeError` — an object with `kind` — and
 * are rethrown untouched. Wrapping them in an `Error` here would flatten the
 * tag a caller switches on into a string it would have to match against.
 */
export const invoke: Invoke = async (command, args) => {
  try {
    return await tauriInvoke(command, args);
  } catch (thrown) {
    // Into the same file as the Rust side, so a panel's complaint sits beside
    // the command it called. Rethrown untouched: the caller switches on the
    // tag, and swallowing it here would turn a refusal into a silence.
    error(`${command} failed: ${JSON.stringify(thrown)}`);
    throw thrown;
  }
};

/** The scheme `plugin::serve` answers. */
const PLUGIN_SCHEME = "yukiplugin";

/**
 * The address of a file in an installed plugin.
 *
 * Tauri spells a scheme differently per platform, so the prefix is its to
 * say. The path is joined on rather than passed through it: it would escape
 * the slashes, and a module's own relative imports need them.
 */
export function pluginUrl(directory: string, file: string): string {
  const path = [directory, ...file.split("/")].map(encodeURIComponent).join("/");
  return `${convertFileSrc("", PLUGIN_SCHEME)}${path}`;
}

/** One path out of a dialog that was told to return one. */
const only = (chosen: string | string[] | null): string | null => (typeof chosen === "string" ? chosen : null);

/**
 * The operating system's own file dialogs.
 *
 * Here and nowhere else, for the reason `invoke` is: a component that opened
 * a dialog itself could only be tested inside Tauri.
 */
export const dialogs: Dialogs = {
  pickDocument: async () =>
    only(await open({ multiple: false, directory: false, filters: [{ name: t("Yukifile document"), extensions: ["json"] }] })),
  pickLibrary: async () => only(await open({ multiple: false, directory: true, title: t("Open a library folder") })),
  pickInbox: async () => only(await open({ multiple: false, directory: true, title: t("Where do downloads land?") })),
  pickTarget: async () =>
    save({ defaultPath: "library.json", filters: [{ name: t("Yukifile document"), extensions: ["json"] }] }),
  pickFiles: async () => (await open({ multiple: true, directory: false, title: t("Bring files into the library") })) ?? [],
  pickFolders: async () => (await open({ multiple: true, directory: true, title: t("Bring folders into the library") })) ?? [],
  pickPluginArchive: async () =>
    only(await open({ multiple: false, directory: false, filters: [{ name: t("Plugin archive"), extensions: ["zip"] }] })),
  pickPluginFolder: async () => only(await open({ multiple: false, directory: true, title: t("Choose a plugin's folder") })),
};

/**
 * Hear files being dragged onto the window from outside.
 *
 * The browser's own drop event knows a file's name and not its path, so the
 * window tells us instead. Returns the way to stop listening.
 */
export async function onFilesDropped(hear: (drop: Drop) => void): Promise<() => void> {
  return getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === "enter") hear({ kind: "over", count: payload.paths.length });
    else if (payload.type === "drop") hear({ kind: "drop", paths: payload.paths });
    else if (payload.type === "leave") hear({ kind: "left" });
  });
}
