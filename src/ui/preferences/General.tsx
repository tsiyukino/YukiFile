/** How the window looks and what language it speaks. */

import { FormControl, Select } from "@primer/react";

import { languageFor, LANGUAGES, t, type Language } from "../../i18n/index.js";
import type { AppApi } from "../../plugin-host/commands.js";
import { Section } from "../Section.js";
import { valueOf, type Stored } from "../Settings.js";
import { parsePreference, THEME, type ThemePreference } from "../theme.js";

/** The library setting the language is kept under. Absent follows the system. */
export const LANGUAGE = "language";

export interface GeneralProps {
  readonly app: AppApi;
  readonly stored: Stored;
  readonly onTheme: (preference: ThemePreference) => void;
  readonly onLanguage: (language: Language) => void;
}

export function General({ app, stored, onTheme, onLanguage }: GeneralProps): React.JSX.Element {
  const { settings, working, run } = stored;
  return (
    <Section title={t("Appearance")}>
      <FormControl disabled={working}>
        <FormControl.Label>{t("Language")}</FormControl.Label>
        <Select
          value={valueOf(settings, LANGUAGE) ?? ""}
          onChange={(event) => {
            const chosen = event.target.value;
            run(
              () => app.settingSet(LANGUAGE, chosen),
              () => onLanguage(languageFor(chosen, navigator.languages)),
            );
          }}
        >
          <Select.Option value="">{t("Follow the system")}</Select.Option>
          {LANGUAGES.map((offered) => (
            <Select.Option key={offered.id} value={offered.id}>
              {offered.name}
            </Select.Option>
          ))}
        </Select>
      </FormControl>
      <FormControl disabled={working}>
        <FormControl.Label>{t("Theme")}</FormControl.Label>
        <Select
          value={parsePreference(valueOf(settings, THEME))}
          onChange={(event) => {
            const next = parsePreference(event.target.value);
            run(
              () => app.settingSet(THEME, next === "system" ? "" : next),
              () => onTheme(next),
            );
          }}
        >
          <Select.Option value="system">{t("Follow the system")}</Select.Option>
          <Select.Option value="light">{t("Light")}</Select.Option>
          <Select.Option value="dark">{t("Dark")}</Select.Option>
        </Select>
      </FormControl>
    </Section>
  );
}
