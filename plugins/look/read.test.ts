import { describe, expect, test } from "vitest";

import { reads, textOf } from "./read.js";

/** `この商品は利用規約に従ってご利用ください。` as Shift_JIS wrote it. */
const JAPANESE = Uint8Array.from(
  "82b182cc8fa4956982cd97989770 8b4b96f182c98f5d82c182c482b297989770 82ad82be82b382a28142".replaceAll(" ", "").match(/../g) ?? [],
  (byte) => parseInt(byte, 16),
);
/** `请先阅读使用说明` as GBK wrote it. */
const CHINESE = Uint8Array.from("c7ebcfc8d4c4b6c1cab9d3c3cbb5c3f7".match(/../g) ?? [], (byte) => parseInt(byte, 16));

describe("text in whatever it was written in", () => {
  test("Unicode is taken at its word", () => {
    expect(textOf(new TextEncoder().encode("利用規約 v1"))).toEqual({ text: "利用規約 v1", encoding: "utf-8" });
    expect(textOf(Uint8Array.of(0xff, 0xfe, 0x41, 0x00))).toEqual({ text: "A", encoding: "utf-16le" });
  });

  test("a Japanese shop's readme reads as Japanese and a Chinese one as Chinese", () => {
    expect(textOf(JAPANESE)).toEqual({ text: "この商品は利用規約に従ってご利用ください。", encoding: "shift_jis" });
    expect(textOf(CHINESE)).toEqual({ text: "请先阅读使用说明", encoding: "gb18030" });
  });

  test("a file cut in the middle of a character still reads", () => {
    const bytes = new TextEncoder().encode("規約");
    expect(textOf(bytes.subarray(0, 5), true)).toEqual({ text: "規", encoding: "utf-8" });
  });

  test("bytes that are nothing at all are shown rather than refused", () => {
    expect(textOf(Uint8Array.of(0xff, 0x00, 0xff)).encoding).toBe("windows-1252");
  });

  test("kana reads better than half-width kana", () => {
    expect(reads("ください")).toBeGreaterThan(0);
    expect(reads("ﾇｾｧ")).toBeLessThan(0);
  });
});
