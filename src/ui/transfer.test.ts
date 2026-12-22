import { describe, expect, test, vi } from "vitest";

import type { AppApi } from "../plugin-host/commands.js";
import { exportLibrary, importDocument } from "./transfer.js";

const imported = { written: 10, unchanged: 3, objects_created: 2, terms: 0, edges: 0, pending: 4 };

describe("exporting", () => {
  test("writes where the dialog says and counts what it wrote", async () => {
    const libraryExportFile = vi.fn(async () => ({ objects: 174, terms: 76, edges_left_out: 2 }));
    const done = await exportLibrary({ libraryExportFile } as unknown as AppApi, { pickTarget: async () => "/out.json" });
    expect(libraryExportFile).toHaveBeenCalledWith("/out.json");
    expect(done).toEqual({
      line: "Exported 174 objects, 76 terms, 2 links to objects with no location left out",
      changed: false,
    });
  });

  test("closing the dialog is not an export", async () => {
    const libraryExportFile = vi.fn();
    const done = await exportLibrary({ libraryExportFile } as unknown as AppApi, { pickTarget: async () => null });
    expect(done).toBeUndefined();
    expect(libraryExportFile).not.toHaveBeenCalled();
  });
});

describe("importing", () => {
  test("says what arrived and that the library changed", async () => {
    const libraryImportFile = vi.fn(async () => imported);
    const done = await importDocument({ libraryImportFile } as unknown as AppApi, { pickDocument: async () => "/in.json" });
    expect(done).toEqual({ line: "Imported: 2 added, 10 written, 3 unchanged, some need review", changed: true });
  });

  test("a document that says nothing new changes nothing", async () => {
    const libraryImportFile = async () => ({ ...imported, written: 0, objects_created: 0, pending: null });
    const done = await importDocument({ libraryImportFile } as unknown as AppApi, { pickDocument: async () => "/in.json" });
    expect(done?.changed).toBe(false);
  });

  test("a refusal is the caller's to show", async () => {
    const libraryImportFile = async () => Promise.reject({ kind: "bad_request" });
    await expect(
      importDocument({ libraryImportFile } as unknown as AppApi, { pickDocument: async () => "/in.json" }),
    ).rejects.toEqual({ kind: "bad_request" });
  });
});
