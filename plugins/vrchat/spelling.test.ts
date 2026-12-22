import { describe, expect, test } from "vitest";

import { piecesOf, readable, says, squeezed } from "./spelling.js";

const inText = (text: string, name: string): boolean => says(readable(text), name);

describe("cutting a name where a reader would", () => {
  test.each([
    ["MoonlitParlor_Toffee_v1.2", ["moonlit", "parlor", "toffee", "v", "1", "2"]],
    ["ForMirelle", ["for", "mirelle"]],
    ["PBToffee", ["pb", "toffee"]],
    ["ミレル対応セット", ["ミレル", "対応", "セット"]],
    ["ＴＯＦＦＥＥ", ["toffee"]],
  ])("%s", (text, pieces) => {
    expect(piecesOf(text)).toEqual(pieces);
  });
});

describe("whether a text says a name", () => {
  test.each([
    ["Lantern_Toffee.unitypackage", "Toffee"],
    ["LanternToffeeSet", "Toffee"],
    ["TOFFEE only", "Toffee"],
    ["NightOwl_dress", "Night Owl"],
    ["night_owl", "NightOwl"],
  ])("%s says %s", (text, name) => {
    expect(inText(text, name)).toBe(true);
  });

  test.each([
    ["Version2", "Sion"],
    ["Toffeeish", "Toffee"],
    ["conversion", "Sion"],
    ["", "Toffee"],
    ["Toffee", ""],
  ])("%s does not say %s", (text, name) => {
    expect(inText(text, name)).toBe(false);
  });

  test.each([
    ["ミレル用ドレス", "ミレル"],
    ["【ミレル・トフィ対応】", "トフィ"],
    ["みれるちゃん専用", "みれる"],
    ["雛菊用", "雛菊"],
    ["ミレル ナナ用", "ミレル・ナナ"],
    ["灯用テクスチャ", "灯"],
    ["灯", "灯"],
  ])("%s says %s", (text, name) => {
    expect(inText(text, name)).toBe(true);
  });

  test.each([
    ["ミレルナ用", "ミレル"],
    ["アミレル", "ミレル"],
    ["みれるなら", "みれる"],
    ["街灯の光", "灯"],
    ["灯台", "灯"],
  ])("%s does not say %s", (text, name) => {
    expect(inText(text, name)).toBe(false);
  });

  test("spellings are compared without case, width or punctuation", () => {
    expect(squeezed("Night-Owl ")).toBe(squeezed("ＮＩＧＨＴ owl"));
  });
});
