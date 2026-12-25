/**
 * Where a person can be in the window, and what each place is called.
 *
 * The sidebar and the command palette list the same places, so the list is
 * made once: the shell's own, with the plugins' pages after the library.
 */

import {
  AppsIcon,
  CheckCircleIcon,
  FileDirectoryIcon,
  GearIcon,
  HistoryIcon,
  ImageIcon,
  InboxIcon,
  TagIcon,
  ToolsIcon,
  type Icon,
} from "@primer/octicons-react";

import { label, t } from "../i18n/index.js";
import type { PluginView } from "./plugins.js";

export type Place = "library" | "inbox" | "files" | "names" | "review" | "activity" | "tidy" | "settings" | `view:${string}`;

export interface PlaceRow {
  readonly place: Place;
  readonly label: string;
  readonly icon: Icon;
}

/** The place a plugin's page is. */
export function placeOf(view: PluginView): Place {
  return `view:${view.key}`;
}

/** Every place but settings, which sits apart. */
export function placesWith(views: readonly PluginView[]): PlaceRow[] {
  return [
    { place: "library", label: t("Library"), icon: ImageIcon },
    ...views.map((view) => ({ place: placeOf(view), label: label(view.title), icon: AppsIcon })),
    { place: "inbox", label: t("New downloads"), icon: InboxIcon },
    { place: "files", label: t("Files"), icon: FileDirectoryIcon },
    { place: "names", label: t("Tags and names"), icon: TagIcon },
    { place: "review", label: t("Review"), icon: CheckCircleIcon },
    { place: "activity", label: t("Recent changes"), icon: HistoryIcon },
    { place: "tidy", label: t("Tidy up"), icon: ToolsIcon },
  ];
}

export function settingsPlace(): PlaceRow {
  return { place: "settings", label: t("Settings"), icon: GearIcon };
}
