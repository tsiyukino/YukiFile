/**
 * What the application's words read as.
 *
 * The English is the key, as in gettext: `t("Open file")` reads as itself
 * until a dictionary has it. Code stays legible, an untranslated string is a
 * readable one rather than `files.open.label`, and a test can list every key
 * a dictionary is missing (`i18n.test.ts`).
 *
 * # Plugins bring their own
 *
 * A manifest's `labels` are words in the same form, added when the plugins
 * are read. The application's dictionary wins where both have a word, so a
 * plugin cannot rename the application's buttons.
 *
 * The language is module state rather than a context: `t` is called from
 * plain functions as often as from components, and one window has one
 * language. The root re-renders everything when it changes.
 */

import type { Manifest } from "../plugin-host/types.js";
import { zhCN } from "./zh-CN.js";

export type Words = Readonly<Record<string, string>>;

/** The languages offered, each by its own name. */
export const LANGUAGES = [
  { id: "en", name: "English" },
  { id: "zh-CN", name: "简体中文" },
] as const;

export type Language = (typeof LANGUAGES)[number]["id"];

/** What the application itself can say. English is its own dictionary. */
const OWN: Readonly<Record<Language, Words>> = { en: {}, "zh-CN": zhCN };

let current: Language = "en";
let fromPlugins: Words = {};
let manifests: readonly Manifest[] = [];

function gatherPluginWords(): void {
  const words: Record<string, string> = {};
  for (const manifest of manifests) {
    for (const [word, translation] of Object.entries(manifest.labels?.[current] ?? {})) words[word] ??= translation;
  }
  fromPlugins = words;
}

export function language(): Language {
  return current;
}

export function setLanguage(next: Language): void {
  current = next;
  gatherPluginWords();
}

/** Take the words the running plugins brought. */
export function setPluginWords(plugins: readonly Manifest[]): void {
  manifests = plugins;
  gatherPluginWords();
}

/** The language to use, given the stored choice and what the system prefers. */
export function languageFor(stored: string | null | undefined, system: readonly string[]): Language {
  const chosen = LANGUAGES.find((offered) => offered.id === stored);
  if (chosen) return chosen.id;
  for (const preferred of system) {
    const base = preferred.toLowerCase().split("-")[0];
    const match = LANGUAGES.find((offered) => offered.id.toLowerCase().split("-")[0] === base);
    if (match) return match.id;
  }
  return "en";
}

/** A word's translation, or nothing when no dictionary has it. */
export function translated(word: string): string | undefined {
  return OWN[current][word] ?? fromPlugins[word];
}

/** Values for a string's `{names}`. */
export type Values = Readonly<Record<string, string | number>>;

function filled(text: string, values: Values | undefined): string {
  if (!values) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

/** Say something: its translation if there is one, with `{names}` filled in. */
export function t(text: string, values?: Values): string {
  return filled(translated(text) ?? text, values);
}

/**
 * Say something about a number of things, `{n}` being the number.
 *
 * A dictionary holds only the plural: the languages it covers besides
 * English do not inflect for number.
 */
export function tn(n: number, one: string, many: string, values?: Values): string {
  const text = translated(many) ?? (n === 1 ? one : many);
  return filled(text, { n, ...values });
}

/** A name out of the data model inside a sentence: translated, or as it is. */
export function word(name: string): string {
  return translated(name) ?? name;
}

/**
 * A name out of the data model as a label: `fetch listing`, `category`.
 *
 * Translated when something translates it, otherwise its own spelling with a
 * capital and without underscores.
 */
export function label(name: string): string {
  const known = translated(name);
  if (known !== undefined || name === "") return known ?? name;
  return name.charAt(0).toUpperCase() + name.slice(1).replace(/_/g, " ");
}

/** A plugin's own name for itself, in the current language. */
export function pluginName(plugin: Pick<Manifest, "id" | "name" | "labels">): string {
  const name = plugin.name || plugin.id;
  return plugin.labels?.[current]?.[name] ?? translated(name) ?? name;
}

/** A moment as this language writes a date. */
export function dateOf(milliseconds: number): string {
  return new Intl.DateTimeFormat(current, { dateStyle: "medium" }).format(milliseconds);
}

/** A moment as the time of its day. */
export function timeOf(milliseconds: number): string {
  return new Intl.DateTimeFormat(current, { timeStyle: "short" }).format(milliseconds);
}

/** A day the way somebody says it: today, yesterday, or its date. */
export function dayOf(milliseconds: number, now: number = Date.now()): string {
  const midnight = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
  // Rounded, because a day with a clock change in it is not 24 hours.
  const days = Math.round((midnight(now) - midnight(milliseconds)) / 86_400_000);
  if (days === 0) return t("Today");
  if (days === 1) return t("Yesterday");
  return new Intl.DateTimeFormat(current, { dateStyle: "full" }).format(milliseconds);
}
