/**
 * Every setting without a control of its own, as keys and values.
 *
 * A plugin may read a key it never declared, and an old library may hold one
 * nothing reads any more. Both can be seen and changed here.
 */

import { Button, FormControl, IconButton, Stack, TextInput } from "@primer/react";
import { XIcon } from "@primer/octicons-react";
import { useState } from "react";

import { t } from "../../i18n/index.js";
import type { AppApi, SettingRow } from "../../plugin-host/commands.js";
import { settingKey, type Manifest } from "../../plugin-host/types.js";
import { automaticActionsOf, switchKey } from "../automatic.js";
import { HABITS, INBOX } from "../downloads.js";
import { LAYOUT } from "../ObjectGrid.js";
import { Section } from "../Section.js";
import type { Stored } from "../Settings.js";
import { THEME } from "../theme.js";
import { keyOf, viewsFrom } from "../views.js";
import { LANGUAGE } from "./General.js";

/** Keys something else on screen already sets. */
function drawnElsewhere(plugins: readonly Manifest[], settings: readonly SettingRow[]): ReadonlySet<string> {
  return new Set([
    THEME,
    LANGUAGE,
    LAYOUT,
    INBOX,
    HABITS,
    ...viewsFrom(settings).map((view) => keyOf(view.id)),
    ...automaticActionsOf(plugins).map(switchKey),
    ...plugins.flatMap((plugin) => (plugin.contributes?.settings ?? []).map((setting) => settingKey(plugin.id, setting.key))),
  ]);
}

export interface AdvancedProps {
  readonly app: AppApi;
  readonly stored: Stored;
  readonly plugins: readonly Manifest[];
}

export function Advanced({ app, stored, plugins }: AdvancedProps): React.JSX.Element {
  const { settings, working, run } = stored;
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const drawn = drawnElsewhere(plugins, settings);
  const rows = settings.filter((row) => !drawn.has(row.key));

  return (
    <Section title={t("Other settings")} detail={t("What the library remembers that has no control of its own.")}>
      {rows.length === 0 && <p className="yk-muted">{t("Nothing else is stored.")}</p>}
      {rows.length > 0 && (
        <ul className="yk-edit-rows">
          {rows.map((row) => (
            <li key={row.key} className="yk-edit-row">
              <span className="yk-edit-row-text yk-mono">
                {row.key} = {row.value}
              </span>
              <IconButton
                icon={XIcon}
                size="small"
                variant="invisible"
                disabled={working}
                aria-label={t("Clear {what}", { what: row.key })}
                onClick={() => run(() => app.settingSet(row.key, ""))}
              />
            </li>
          ))}
        </ul>
      )}
      <Stack direction="horizontal" gap="condensed" align="end" wrap="wrap">
        <FormControl>
          <FormControl.Label>{t("Key")}</FormControl.Label>
          <TextInput value={key} onChange={(event) => setKey(event.target.value)} />
        </FormControl>
        <FormControl>
          <FormControl.Label>{t("Value")}</FormControl.Label>
          <TextInput value={value} onChange={(event) => setValue(event.target.value)} />
        </FormControl>
        <Button
          disabled={working || key.trim() === ""}
          onClick={() =>
            run(
              () => app.settingSet(key.trim(), value),
              () => {
                setKey("");
                setValue("");
              },
            )
          }
        >
          {t("Set")}
        </Button>
      </Stack>
    </Section>
  );
}
