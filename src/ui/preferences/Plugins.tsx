/**
 * What this library can do, and what each part of it was told.
 *
 * # A switch takes effect at the next start
 *
 * Plugins are read once, when the library opens, and everything on screen was
 * drawn from them. A switch is written at once, and the page offers the
 * restart that makes it so.
 *
 * # Installing one is trusting it
 *
 * A plugin's code runs in this window. It is handed only the commands the
 * allowlist names, but a page's script is a page's script, so the question
 * asked before installing says so.
 */

import { Banner, Button } from "@primer/react";
import { InlineMessage } from "@primer/react/experimental";
import { FileDirectoryIcon, FileZipIcon, PackageIcon } from "@primer/octicons-react";

import { t } from "../../i18n/index.js";
import type { AppApi, PluginRow } from "../../plugin-host/commands.js";
import type { Manifest } from "../../plugin-host/types.js";
import type { Ask } from "../ask.js";
import type { Dialogs } from "../desktop.js";
import { CommandMenu } from "../Menu.js";
import { Section } from "../Section.js";
import type { Stored } from "../Settings.js";
import { PluginCard } from "./PluginCard.js";

export interface PluginsProps {
  readonly app: AppApi;
  readonly ask: Ask;
  readonly dialogs: Pick<Dialogs, "pickFolder" | "pickPluginArchive" | "pickPluginFolder">;
  readonly stored: Stored;
  /** The running plugins' declarations. */
  readonly manifests: readonly Manifest[];
  readonly onChanged: () => void;
}

/** The list to write: everything on is no list, so what is installed later runs too. */
export function listFor(rows: readonly PluginRow[], on: ReadonlySet<string>): string[] | null {
  return rows.every((row) => on.has(row.id)) ? null : rows.map((row) => row.id).filter((id) => on.has(id));
}

export function Plugins({ app, ask, dialogs, stored, manifests, onChanged }: PluginsProps): React.JSX.Element {
  const { info, working, run } = stored;
  const enabled = new Set(info.plugins.filter((row) => row.enabled).map((row) => row.id));
  const restart = info.plugins.some((row) => row.enabled !== row.running);

  const toggle = (row: PluginRow): void => {
    const next = new Set(enabled);
    if (!next.delete(row.id)) next.add(row.id);
    run(() => app.pluginsEnable(listFor(info.plugins, next)));
  };

  const install = async (pick: () => Promise<string | null>): Promise<void> => {
    const from = await pick();
    if (from === null) return;
    const sure = await ask.confirm({
      title: t("Install this plugin?"),
      body: (
        <>
          <p className="yk-mono">{from}</p>
          <p>
            {t(
              "A plugin is a program. It runs inside this window and can read what your library knows. Install one only if you trust whoever made it.",
            )}
          </p>
        </>
      ),
      action: t("Install"),
    });
    if (!sure) return;
    run(async () => {
      const added = await app.pluginInstall(from);
      // A library that chose its plugins would leave the new one off, which
      // is not what installing it from here means.
      if (info.chosen) await app.pluginsEnable([...enabled, added.id]);
    });
  };

  const remove = async (row: PluginRow, name: string): Promise<void> => {
    const sure = await ask.confirm({
      title: t("Remove {name}?", { name }),
      body: t("The plugin goes to the recycle bin. What it recorded in your libraries stays."),
      action: t("Remove"),
      danger: true,
    });
    if (sure) run(() => app.pluginRemove(row.id));
  };

  return (
    <>
      {restart && (
        <Banner
          title={t("Restart to finish")}
          description={t("Plugins are read when Yukifile starts.")}
          variant="info"
          primaryAction={
            <Banner.PrimaryAction disabled={working} onClick={() => run(() => app.appRestart())}>
              {t("Restart now")}
            </Banner.PrimaryAction>
          }
        />
      )}
      <Section
        title={t("Installed plugins")}
        detail={t("Everything Yukifile knows about a kind of file comes from a plugin. Switching one off hides what it adds; nothing it recorded is lost.")}
        end={
          <CommandMenu
            commands={[
              {
                key: "zip",
                group: "install",
                label: t("From a zip file…"),
                icon: FileZipIcon,
                disabled: working,
                run: () => void install(dialogs.pickPluginArchive),
              },
              {
                key: "folder",
                group: "install",
                label: t("From a folder…"),
                icon: PackageIcon,
                disabled: working,
                run: () => void install(dialogs.pickPluginFolder),
              },
            ]}
          >
            {t("Install a plugin")}
          </CommandMenu>
        }
      >
        {info.plugins.map((row) => (
          <PluginCard
                dialogs={dialogs}
            key={row.id}
            app={app}
            row={row}
            manifest={manifests.find((manifest) => manifest.id === row.id)}
            stored={stored}
            onToggle={() => toggle(row)}
            onRemove={(name) => void remove(row, name)}
            onChanged={onChanged}
          />
        ))}
        {info.skipped.map(([directory, reason]) => (
          <InlineMessage key={directory} variant="warning">
            {directory}: {reason}
          </InlineMessage>
        ))}
        <div>
          <Button leadingVisual={FileDirectoryIcon} variant="invisible" onClick={() => run(() => app.pluginFolderOpen())}>
            {t("Open the plugins folder")}
          </Button>
        </div>
      </Section>
    </>
  );
}
