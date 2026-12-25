/**
 * One plugin: what it is, whether it runs, where it may reach, and the
 * settings its manifest declares.
 */

import { Button, FormControl, Label, Select, Text, TextInput, ToggleSwitch } from "@primer/react";
import { TrashIcon } from "@primer/octicons-react";
import { useState } from "react";

import { label, pluginName, t, translated } from "../../i18n/index.js";
import type { AppApi, PluginRow } from "../../plugin-host/commands.js";
import { settingKey, type Manifest, type Setting } from "../../plugin-host/types.js";
import { automaticActionsOf, switchKey } from "../automatic.js";
import type { Dialogs } from "../desktop.js";
import { valueOf, type Stored } from "../Settings.js";

export interface PluginCardProps {
  readonly app: AppApi;
  readonly row: PluginRow;
  /** Its declaration, when it is running. */
  readonly manifest: Manifest | undefined;
  readonly stored: Stored;
  readonly dialogs: Pick<Dialogs, "pickFolder">;
  readonly onToggle: () => void;
  readonly onRemove: (name: string) => void;
  readonly onChanged: () => void;
}

/** A name for `aria-labelledby`, which reads a list and so allows no spaces. */
const idOf = (key: string): string => `yk-${key.replace(/[^A-Za-z0-9_-]/g, "-")}`;

export function PluginCard({ app, row, manifest, stored, dialogs, onToggle, onRemove, onChanged }: PluginCardProps): React.JSX.Element {
  const { working } = stored;
  const name = pluginName(row);
  const contributes = manifest?.contributes ?? {};
  const automatic = automaticActionsOf(manifest ? [manifest] : []);
  const settings = contributes.settings ?? [];
  const reaches = contributes.hosts ?? [];
  const opens = contributes.opens ?? [];

  return (
    <article className="yk-plugin" data-off={row.enabled ? undefined : "true"}>
      <header className="yk-plugin-head">
        <div>
          <Text as="h3" id={idOf(row.id)} className="yk-plugin-name">
            {name}
          </Text>
          {row.version && <span className="yk-muted yk-plugin-version">{row.version}</span>}
          {row.origin === "installed" && <Label>{t("installed by you")}</Label>}
          {row.enabled !== row.running && <Label variant="attention">{t("after restart")}</Label>}
        </div>
        <OnOff of={row.id} on={row.enabled} disabled={working} onToggle={onToggle} />
      </header>
      {row.description && <p className="yk-plugin-says">{translated(row.description) ?? row.description}</p>}
      {(reaches.length > 0 || opens.length > 0) && (
        <p className="yk-muted yk-plugin-reach">
          {[
            ...(reaches.length > 0 ? [t("Goes online to {hosts}, when asked", { hosts: reaches.join(", ") })] : []),
            ...(opens.length > 0 ? [t("Opens {kinds} files with their own program", { kinds: opens.map((kind) => `.${kind}`).join(", ") })] : []),
          ].join(" · ")}
        </p>
      )}

      {(automatic.length > 0 || settings.length > 0) && (
        <div className="yk-plugin-settings">
          {automatic.map((offered) => {
            const key = switchKey(offered);
            const on = valueOf(stored.settings, key) === "on";
            return (
              <Switch
                key={key}
                id={key}
                name={t("Automatically: {what}", { what: label(offered.action) })}
                help={t("When this library opens, and after a scan or an import.")}
                on={on}
                disabled={working}
                onToggle={() =>
                  stored.run(
                    () => app.settingSet(key, on ? "" : "on"),
                    // Switching one on is asking for it: the shell runs it.
                    on ? undefined : onChanged,
                  )
                }
              />
            );
          })}
          {settings.map((setting) => {
            const key = settingKey(row.id, setting.key);
            return (
              <Field
                // Keyed on the value, so what the core stored is what is shown.
                key={`${key}=${valueOf(stored.settings, key) ?? ""}`}
                id={key}
                setting={setting}
                value={valueOf(stored.settings, key) ?? setting.default ?? ""}
                disabled={working}
                onPick={() => dialogs.pickFolder(label(setting.label))}
                onSet={(value) => stored.run(() => app.settingSet(key, value === setting.default ? "" : value), onChanged)}
              />
            );
          })}
        </div>
      )}

      {row.origin === "installed" && (
        <div>
          <Button size="small" variant="danger" leadingVisual={TrashIcon} disabled={working} onClick={() => onRemove(name)}>
            {t("Remove…")}
          </Button>
        </div>
      )}
    </article>
  );
}

function Switch({
  id,
  name,
  help,
  on,
  disabled,
  onToggle,
}: {
  readonly id: string;
  readonly name: string;
  readonly help: string | undefined;
  readonly on: boolean;
  readonly disabled: boolean;
  readonly onToggle: () => void;
}): React.JSX.Element {
  return (
    <div className="yk-switch-row">
      <div>
        <Text id={idOf(id)} weight="semibold">
          {name}
        </Text>
        {help && <div className="yk-muted yk-switch-caption">{help}</div>}
      </div>
      <OnOff of={id} on={on} disabled={disabled} onToggle={onToggle} />
    </div>
  );
}

/** Primer's switch, saying which way it is in the window's language. */
function OnOff({ of, on, disabled, onToggle }: {
  readonly of: string;
  readonly on: boolean;
  readonly disabled: boolean;
  readonly onToggle: () => void;
}): React.JSX.Element {
  return (
    <ToggleSwitch
      size="small"
      aria-labelledby={idOf(of)}
      checked={on}
      disabled={disabled}
      onClick={onToggle}
      buttonLabelOn={t("On")}
      buttonLabelOff={t("Off")}
    />
  );
}

/** One declared setting, drawn as its kind asks. */
function Field({
  id,
  setting,
  value,
  disabled,
  onPick,
  onSet,
}: {
  readonly id: string;
  readonly setting: Setting;
  readonly value: string;
  readonly disabled: boolean;
  readonly onPick: () => Promise<string | null>;
  readonly onSet: (value: string) => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState(value);
  const name = label(setting.label);
  const help = setting.help === undefined ? undefined : (translated(setting.help) ?? setting.help);

  if (setting.kind === "toggle") {
    const on = value === "on";
    return <Switch id={id} name={name} help={help} on={on} disabled={disabled} onToggle={() => onSet(on ? "off" : "on")} />;
  }
  if (setting.kind === "folder") {
    const pick = (): void => void onPick().then((folder) => (folder === null ? undefined : onSet(folder)));
    return (
      <div className="yk-switch-row" role="group" aria-label={name}>
        <div>
          <Text weight="semibold">{name}</Text>
          {value !== "" && <div className="yk-mono">{value}</div>}
          {help && <div className="yk-muted yk-switch-caption">{help}</div>}
        </div>
        <span className="yk-files-chosen">
          {value !== "" && (
            <Button size="small" variant="invisible" disabled={disabled} onClick={() => onSet("")}>
              {t("Clear")}
            </Button>
          )}
          <Button size="small" disabled={disabled} onClick={pick}>
            {t("Choose…")}
          </Button>
        </span>
      </div>
    );
  }
  const commit = (): void => {
    if (typed.trim() !== value) onSet(typed.trim());
  };
  return (
    <FormControl disabled={disabled}>
      <FormControl.Label>{name}</FormControl.Label>
      {setting.kind === "choice" ? (
        <Select value={value} onChange={(event) => onSet(event.target.value)}>
          {(setting.options ?? []).map((option) => (
            <Select.Option key={option} value={option}>
              {label(option)}
            </Select.Option>
          ))}
        </Select>
      ) : (
        <TextInput
          type={setting.kind === "number" ? "number" : "text"}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) commit();
          }}
        />
      )}
      {help && <FormControl.Caption>{help}</FormControl.Caption>}
    </FormControl>
  );
}
