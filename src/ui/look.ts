/**
 * What there is to look at, and how the window says so.
 *
 * Anything on screen that can be looked at carries a `data-look` naming it:
 * `object:812`, `file:Hair/bob.zip`, `folder:Hair`. Pressing the space bar
 * looks at the one that has the focus or is under the pointer, and the arrow
 * keys go through the rest in the order they are drawn. A page that shows
 * things says what they are and gets all of it.
 */

import type { Loaded } from "../plugin-host/loader.js";
import { previewComponent, type Looked, type Preview } from "../plugin-host/panel.js";
import type { Manifest } from "../plugin-host/types.js";

/** One thing to look at. */
export type Subject =
  | { readonly of: "object"; readonly id: string }
  | { readonly of: "file" | "folder"; readonly path: string }
  | { readonly of: "member"; readonly path: string; readonly member: string };

export function keyOf(subject: Subject): string {
  switch (subject.of) {
    case "object":
      return `object:${subject.id}`;
    case "member":
      return `member:${JSON.stringify([subject.path, subject.member])}`;
    default:
      return `${subject.of}:${subject.path}`;
  }
}

export function subjectOf(key: string): Subject | undefined {
  const colon = key.indexOf(":");
  const rest = key.slice(colon + 1);
  switch (key.slice(0, colon)) {
    case "object":
      return { of: "object", id: rest };
    case "file":
      return { of: "file", path: rest };
    case "folder":
      return { of: "folder", path: rest };
    case "member": {
      const [path, member] = JSON.parse(rest) as [string, string];
      return { of: "member", path, member };
    }
    default:
      return undefined;
  }
}

/** Everything on screen that can be looked at, in the order it is drawn. */
export function onScreen(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-look]")).filter((at) => at.closest("[hidden]") === null);
}

/** What the space bar means now: what has the focus, or else what is under the pointer. */
export function pointedAt(): string | undefined {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused !== document.body) {
    // A box ticked with the space bar stays a box ticked with the space bar.
    // Only the part that stands for the whole thing gives the key up.
    const holder = focused.closest<HTMLElement>("[data-look]");
    if (holder && (focused === holder || focused.hasAttribute("data-look-by"))) return holder.dataset["look"];
    if (focused.matches("button, a[href], input, select, textarea, summary, video, audio, [role=button], [role=option]")) return undefined;
  }
  return onScreen()
    .filter((at) => at.matches(":hover"))
    .pop()?.dataset["look"];
}

export function extensionOf(name: string): string {
  const file = name.split("/").pop() ?? "";
  const dot = file.lastIndexOf(".");
  return dot <= 0 ? "" : file.slice(dot + 1).toLowerCase();
}

export interface Offered {
  readonly plugin: Manifest;
  readonly specifier: string;
}

/** The plugin that draws files of this name, if one does. The first to say so wins. */
export function previewFor(plugins: readonly Manifest[], name: string): Offered | undefined {
  const extension = extensionOf(name);
  for (const plugin of plugins) {
    const previews = plugin.contributes?.previews;
    const specifier = previews && Object.hasOwn(previews, extension) ? previews[extension] : undefined;
    if (specifier !== undefined) return { plugin, specifier };
  }
  return undefined;
}

export function drawnBy(offered: Offered, loaded: readonly Loaded[]): Preview | undefined {
  return previewComponent(loaded.find((entry) => entry.manifest.id === offered.plugin.id)?.modules.get(offered.specifier));
}

/** What the file at the end of a look is called. */
export function nameOf(at: Looked): string {
  return (at.member ?? at.path).split("/").pop() ?? "";
}
