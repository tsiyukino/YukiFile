import { describe, expect, test } from "vitest";

import { fitsFrom } from "./fits.js";
import { rosterFrom } from "./roster.js";

const roster = rosterFrom([], [
  { label: "Mirelle", aliases: ["ミレル"] },
  { label: "Tof", aliases: ["トフ"] },
  { label: "Peach", aliases: ["ピーチ"], common: true },
  { label: "Akari", aliases: ["灯"] },
]);
const fits = (listing: Parameters<typeof fitsFrom>[0]): string[] => fitsFrom(listing, roster).map((avatar) => avatar.id);

describe("what a shop says a product fits", () => {
  test("the title, what can be bought and the tags", () => {
    expect(fits({ title: "【ミレル対応】Lantern", variations: ["Tof用", "Full set"], tags: ["Akari"] })).toEqual(["mirelle", "tof", "akari"]);
  });

  test("the description only when those name none", () => {
    expect(fits({ title: "Lantern", description: "対応アバター\n・ミレル" })).toEqual(["mirelle"]);
    expect(fits({ title: "Lantern for Tof", description: "See also our Mirelle hair" })).toEqual(["tof"]);
  });

  test("a short name in prose is as likely a word", () => {
    expect(fits({ title: "Lantern", description: "tof 灯 Peach" })).toEqual([]);
  });

  test("a colour is not an avatar on its own", () => {
    expect(fits({ title: "Peach skirt" })).toEqual([]);
    expect(fits({ title: "Skirt", variations: ["Mirelle", "Peach"] })).toEqual(["mirelle", "peach"]);
  });
});
