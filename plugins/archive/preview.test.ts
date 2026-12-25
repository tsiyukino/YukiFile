import { expect, test } from "vitest";

import type { ArchiveMember } from "../../src/plugin-host/commands.js";
import { sorted } from "./preview.js";

function member(path: string, size = 10): ArchiveMember {
  return { path, size, compressed_size: size, is_dir: path.endsWith("/"), escapes_root: false };
}

test("the terms come first, then the pictures, and a Mac's leavings not at all", () => {
  const members = [
    member("coat/"),
    member("coat/coat.fbx"),
    member("coat/promo.png"),
    member("coat/readme.txt"),
    member("coat/coat.prefab"),
    member("__MACOSX/coat/._readme.txt"),
  ];
  const { seen, rest, files, unpacked } = sorted(members, (name) => /\.(fbx|png|txt)$/.test(name));
  expect(seen.map((one) => one.path)).toEqual(["coat/readme.txt", "coat/promo.png", "coat/coat.fbx"]);
  expect(rest.map((one) => one.path)).toEqual(["coat/coat.prefab"]);
  expect([files, unpacked]).toEqual([4, 40]);
});
