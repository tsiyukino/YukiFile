import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

vi.mock("./invoke.js", () => ({
  dialogs: { pickDocument: async () => null, pickTarget: async () => null, pickLibrary: async () => null },
  invoke: async (command: string) => {
    switch (command) {
      case "plugin_list": return [{"id": "yukifile.archive", "contributes": {"properties": ["archive"], "file_types": {"zip": ["archive"]}, "panels": {"archive": "./panel"}, "columns": {"archive": ["entries", "unpacked"]}}, "directory": "archive"}, {"id": "yukifile.pdf", "contributes": {"properties": ["pdf"], "file_types": {"pdf": ["pdf"]}, "panels": {"pdf": "./panel"}, "viewers": {"pdf": "./viewer"}}, "directory": "pdf"}, {"id": "yukifile.paper", "contributes": {"properties": ["paper"], "shared": ["title"], "forms": {"paper": "./form"}, "panels": {"paper": "./panel"}}, "requires": {"properties": ["pdf"]}, "directory": "paper"}, {"id": "yukifile.unitypackage", "contributes": {"properties": ["unitypackage"], "file_types": {"unitypackage": ["unitypackage"]}, "panels": {"unitypackage": "./panel"}}, "directory": "unitypackage"}, {"id": "yukifile.vrchat", "contributes": {"properties": ["vrchat", "booth"], "shared": ["title", "price", "url", "vendor", "cover"], "vocabularies": ["avatar"], "forms": {"vrchat": "./form", "booth": "./booth-form"}, "panels": {"vrchat": "./panel", "booth": "./booth-panel"}, "actions": {"booth": ["fetch listing"]}, "action_module": "./actions", "hosts": ["booth.pm", "*.booth.pm", "booth.pximg.net"], "facets": ["category", "vendor"], "library_actions": ["scan products", "fetch booth listings"], "automatic_actions": ["fetch booth listings"], "library_action_module": "./action"}, "directory": "vrchat"}, {"id": "yukifile.explorer", "contributes": {"library_actions": ["scan"], "library_action_module": "./action"}, "directory": "explorer"}];
      case "mount_order": return [{ namespace: "archive", instance: 1 }, { namespace: "pdf", instance: 1 }, { namespace: "paper", instance: 1 }];
      case "object_ids": return { ids: ["1"], total: 1 };
      case "object_flat": return { id: "1", shared: { title: [{ value: "Cinder Maid", from: null }] }, regions: [{ property: "archive", instance: 1, fields: {} }], skipped: [], carries: ["archive#1"], locations: [{ path: "a.zip", kind: "file", size: 3 }] };
      case "changes_pending": return [];
      case "object_summaries": return [{ id: "1", name: "Cinder Maid", path: "a.zip", kind: "file", cover: null, children: 0 }];
      case "object_query": return { ids: ["1"], total: 1 };
      case "object_facets": return { total: 1, properties: [{ property: "archive", count: 1 }], fields: [{ field: "category", values: [{ value: "Clothing", count: 1 }] }], vocabularies: [] };
      case "library_recent": return [{ path: "/libraries/vrchat", name: "vrchat", exists: true, current: true }];
      case "library_info": return { root: "/libraries/vrchat", plugins: [], chosen: false, skipped: [] };
      case "object_edges": return [];
      case "path_list": return [];
      case "term_vocabularies": return [];
      case "setting_get": return null;
      default: throw new Error(`unexpected ${command}`);
    }
  },
}));

// Loading five plugins' modules through Vite's glob under a full suite's
// load takes longer than the default five seconds allows.
test("the shell renders a library with one object", { timeout: 30_000 }, async () => {
  const { App } = await import("./App.js");
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  render(<App />);
  expect(await screen.findByText("Cinder Maid", {}, { timeout: 20_000 })).toBeDefined();
  console.log(errors.mock.calls.map((c) => String(c[0]).slice(0, 300)).join("\n---\n"));
});

test("a card opens its page, and Back returns to the grid", { timeout: 30_000 }, async () => {
  const { App } = await import("./App.js");
  const { fireEvent } = await import("@testing-library/react");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  render(<App />);
  const card = await screen.findByRole("button", { name: /Cinder Maid/ }, { timeout: 20_000 });
  fireEvent.click(card);
  const back = await screen.findByRole("button", { name: "Back" }, { timeout: 20_000 });
  // Hidden, not gone: the grid keeps its page and its place while an object
  // is open over it.
  expect(document.querySelector(".yk-grid")?.closest("[hidden]")).not.toBeNull();
  fireEvent.click(back);
  expect(await screen.findByRole("button", { name: /Cinder Maid/ }, { timeout: 20_000 })).toBeDefined();
  expect(document.querySelector(".yk-grid")?.closest("[hidden]")).toBeNull();
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
});
