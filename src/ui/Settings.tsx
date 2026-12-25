/**
 * What the library has decided about itself.
 *
 * How the window looks, which plugins run and what each was told, whose word
 * wins when two disagree, and whatever else is stored. Each is decided once
 * for the whole library, which is why they are here and not on an object's
 * page. This file reads and writes them; each section draws its own part.
 */

import { Spinner } from "@primer/react";
import { InlineMessage } from "@primer/react/experimental";
import { useEffect, useState } from "react";

import { t, type Language } from "../i18n/index.js";
import type { Api, AppApi, LibraryInfo, MountRow, SettingRow } from "../plugin-host/commands.js";
import type { Manifest } from "../plugin-host/types.js";
import type { Ask } from "./ask.js";
import type { Report } from "./command.js";
import type { Dialogs } from "./desktop.js";
import { PageHead } from "./PageHead.js";
import { describe } from "./problem.js";
import { Advanced } from "./preferences/Advanced.js";
import { Backups } from "./preferences/Backups.js";
import { General } from "./preferences/General.js";
import { Plugins } from "./preferences/Plugins.js";
import { Sources } from "./preferences/Sources.js";
import type { ThemePreference } from "./theme.js";

export type SettingsSection = "general" | "plugins" | "sources" | "backups" | "advanced";

/** The sections, in the order the sidebar lists them. */
export const SETTINGS_SECTIONS: readonly { readonly id: SettingsSection; readonly label: string }[] = [
  { id: "general", label: "General" },
  { id: "plugins", label: "Plugins" },
  { id: "sources", label: "Order of sources" },
  { id: "backups", label: "Backups" },
  { id: "advanced", label: "Advanced" },
];

export interface SettingsProps {
  readonly api: Api;
  readonly app: AppApi;
  readonly ask: Ask;
  readonly dialogs: Pick<Dialogs, "pickFolder" | "pickPluginArchive" | "pickPluginFolder">;
  readonly section: SettingsSection;
  /** Changes when the library does, so the order of sources is re-read. */
  readonly generation: number;
  /** The running plugins, for what each may be told. */
  readonly plugins: readonly Manifest[];
  /** The theme changed; the window should follow at once. */
  readonly onTheme: (preference: ThemePreference) => void;
  readonly onLanguage: (language: Language) => void;
  /** Something every page draws from changed. */
  readonly onChanged: () => void;
  /** The library became an earlier one; everything has to be read again. */
  readonly onReopen: (report: Report) => void;
}

/** What every section is given. */
export interface Stored {
  readonly info: LibraryInfo;
  readonly settings: readonly SettingRow[];
  readonly mounts: readonly MountRow[];
  /** A write is under way; nothing else should start. */
  readonly working: boolean;
  /** Do it, re-read everything, then carry on. A refusal is said above. */
  readonly run: (work: () => Promise<unknown>, then?: () => void) => void;
}

/** A stored setting's value, or nothing. */
export function valueOf(settings: readonly SettingRow[], key: string): string | undefined {
  return settings.find((row) => row.key === key)?.value;
}

export function Settings(props: SettingsProps): React.JSX.Element {
  const { api, app, ask, dialogs, section, generation, plugins, onTheme, onLanguage, onChanged, onReopen } = props;
  const [read, setRead] = useState<Pick<Stored, "info" | "settings" | "mounts"> | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [working, setWorking] = useState(false);

  const load = async (): Promise<void> => {
    const [info, settings, mounts] = await Promise.all([app.libraryInfo(), app.settingAll(), api.mountOrder()]);
    setRead({ info, settings, mounts });
  };

  useEffect(() => {
    load().catch((error: unknown) => setProblem(describe(error)));
  }, [api, app, generation]);

  const run: Stored["run"] = (work, then) => {
    setWorking(true);
    setProblem(undefined);
    work()
      .then(load)
      .then(() => then?.())
      .catch((error: unknown) => setProblem(describe(error)))
      .finally(() => setWorking(false));
  };

  const refused = problem && <InlineMessage variant="critical">{problem}</InlineMessage>;
  if (!read) return refused || <Spinner aria-label={t("Reading the settings")} />;

  const stored: Stored = { ...read, working, run };
  const title = SETTINGS_SECTIONS.find((offered) => offered.id === section)?.label ?? "Settings";
  return (
    <div>
      <PageHead title={t(title)} detail={<span className="yk-mono">{read.info.root}</span>} />
      {refused}
      <div className="yk-sections">
        {section === "general" && <General app={app} stored={stored} onTheme={onTheme} onLanguage={onLanguage} />}
        {section === "plugins" && (
          <Plugins app={app} ask={ask} dialogs={dialogs} stored={stored} manifests={plugins} onChanged={onChanged} />
        )}
        {section === "sources" && <Sources app={app} stored={stored} onChanged={onChanged} />}
        {section === "backups" && <Backups app={app} ask={ask} stored={stored} onReopen={onReopen} />}
        {section === "advanced" && <Advanced app={app} stored={stored} plugins={plugins} />}
      </div>
    </div>
  );
}
