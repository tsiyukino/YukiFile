import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";

import type { Manifest } from "../plugin-host/types.js";
import { label, languageFor, pluginName, setLanguage, setPluginWords, t, tn } from "./index.js";
import { MODEL_WORDS, zhCN } from "./zh-CN.js";

afterEach(() => {
  setPluginWords([]);
  setLanguage("en");
});

/** Every source file of the application, tests and dictionaries aside. */
function sources(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test.") && !name.includes("zh-CN"))
    .map((name) => readFileSync(join(directory, name), "utf8"));
}

const STRING = String.raw`"((?:[^"\\]|\\.)*)"`;

/**
 * The words the code says: literals handed to `t`, plurals handed to `tn`,
 * and the `label`, `says` and `KINDS` tables whose entries reach `t` by name.
 */
function said(directory = "src"): Set<string> {
  const words = new Set<string>();
  const patterns = [
    new RegExp(String.raw`\bt\(\s*${STRING}`, "g"),
    new RegExp(String.raw`\btn\(\s*[^,]+,\s*"(?:[^"\\]|\\.)*",\s*${STRING}`, "g"),
    new RegExp(String.raw`\b(?:label|says): ${STRING}`, "g"),
  ];
  for (const source of sources(directory)) {
    for (const pattern of patterns) for (const match of source.matchAll(pattern)) if (match[1]) words.add(match[1]);
    const kinds = /const KINDS[^{]*\{([^}]*)\}/.exec(source)?.[1] ?? "";
    for (const match of kinds.matchAll(new RegExp(STRING, "g"))) if (match[1]) words.add(match[1]);
    const refusals = /const REFUSALS[^{]*\{([^}]*(?:\}[^;][^}]*)*)\};/.exec(source)?.[1] ?? "";
    for (const match of refusals.matchAll(new RegExp(`: ${STRING}`, "g"))) if (match[1]) words.add(match[1]);
  }
  return words;
}

describe("the Chinese dictionary", () => {
  test("has every word the code says", () => {
    expect([...said()].filter((text) => !(text in zhCN))).toEqual([]);
  });

  test("holds nothing the code no longer says", () => {
    const known = new Set([...said(), ...MODEL_WORDS]);
    expect(Object.keys(zhCN).filter((text) => !known.has(text))).toEqual([]);
  });

  test("keeps every {name} of the original", () => {
    const names = (text: string): string[] => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();
    expect(Object.entries(zhCN).filter(([from, to]) => String(names(from)) !== String(names(to)))).toEqual([]);
  });
});

/** The words a manifest puts on screen, the way the shell asks for them. */
function declared(manifest: Manifest): string[] {
  const { contributes = {} } = manifest;
  return [
    manifest.name ?? manifest.id,
    ...(manifest.description ? [manifest.description] : []),
    ...(contributes.properties ?? []),
    ...(contributes.vocabularies ?? []),
    ...(contributes.library_actions ?? []),
    ...Object.values(contributes.actions ?? {}).flat(),
    ...Object.keys(contributes.views ?? {}),
    ...Object.entries(contributes.links ?? {}).flatMap(([vocab, kinds]) => kinds.map((kind) => `${kind} ${vocab}`)),
    ...(contributes.settings ?? []).flatMap((setting) => [setting.label, ...(setting.help ? [setting.help] : []), ...(setting.options ?? [])]),
  ];
}

describe("the built-in plugins in Chinese", () => {
  const plugins = readdirSync("plugins").map((directory) => ({
    directory,
    manifest: JSON.parse(readFileSync(join("plugins", directory, "manifest.json"), "utf8")) as Manifest,
  }));

  test.each(plugins)("$directory translates every word it says", ({ directory, manifest }) => {
    const own = manifest.labels?.["zh-CN"] ?? {};
    const words = [...said(join("plugins", directory)), ...declared(manifest)];
    // A name that is a name in any language is left as it is.
    expect(words.filter((text) => !(text in own) && !(text in zhCN) && text !== manifest.name)).toEqual([]);
  });

  test("two plugins never translate one word differently", () => {
    const first = new Map<string, string>();
    const clashes: string[] = [];
    for (const { manifest } of plugins) {
      for (const [from, to] of Object.entries(manifest.labels?.["zh-CN"] ?? {})) {
        if ((first.get(from) ?? to) !== to) clashes.push(from);
        first.set(from, to);
      }
    }
    expect(clashes).toEqual([]);
  });
});

describe("saying something", () => {
  test("English is its own dictionary, and names are filled in", () => {
    expect(t("Renamed to {name}", { name: "a.zip" })).toBe("Renamed to a.zip");
    expect(tn(1, "{n} object", "{n} objects")).toBe("1 object");
    expect(tn(3, "{n} object", "{n} objects")).toBe("3 objects");
  });

  test("another language has one form for any number", () => {
    setLanguage("zh-CN");
    expect(tn(1, "{n} object", "{n} objects")).toBe("1 个条目");
  });

  test("a word nothing translates is shown as it is", () => {
    setLanguage("zh-CN");
    expect(t("Something new")).toBe("Something new");
    expect(label("grouping_depth")).toBe("Grouping depth");
  });
});

describe("the words a plugin brings", () => {
  const plugin = {
    id: "x.shop",
    name: "Shop",
    labels: { "zh-CN": { Shop: "商店", avatar: "模型", Save: "别的" }, en: { "supports avatar": "Fits avatar" } },
  };

  test("name its own things, in the current language", () => {
    setPluginWords([plugin]);
    expect(label("supports avatar")).toBe("Fits avatar");
    setLanguage("zh-CN");
    expect(label("avatar")).toBe("模型");
    expect(pluginName(plugin)).toBe("商店");
  });

  test("never rename the application's own", () => {
    setPluginWords([plugin]);
    setLanguage("zh-CN");
    expect(t("Save")).toBe("保存");
  });
});

describe("which language to start in", () => {
  test("the one chosen, else the first the system prefers that is offered, else English", () => {
    expect(languageFor("en", ["zh-CN"])).toBe("en");
    expect(languageFor(null, ["ja-JP", "zh-TW"])).toBe("zh-CN");
    expect(languageFor("klingon", ["ja-JP"])).toBe("en");
  });
});
