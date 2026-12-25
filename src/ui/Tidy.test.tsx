import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import type { Api, AppApi, SpareArchive } from "../plugin-host/commands.js";
import type { Ask } from "./ask.js";
import { MergeDialog } from "./Merge.js";
import { Tidy } from "./Tidy.js";

const SPARE: SpareArchive = { archive: "coat.zip", folder: "coat", size: 2048, archive_object: null, folder_object: null };

function show(over: { app?: object; api?: object } = {}) {
  const onReport = vi.fn();
  const onChanged = vi.fn();
  const confirm = vi.fn(async (_: { body: string }) => true);
  const app = {
    folderEmpty: vi.fn(async () => ["old", "old/older"]),
    folderClear: vi.fn(async (folders: readonly string[]) => folders.length),
    archiveUnpacked: vi.fn(async () => [SPARE]),
    fileRecycle: vi.fn(async (paths: readonly string[]) => ({ recycled: paths.length })),
    deedList: async () => [{ id: 7 }],
    deedGather: vi.fn(async () => true),
    objectPlaceless: vi.fn(async () => ["a"]),
    objectsForget: vi.fn(async (ids: readonly string[]) => ids.length),
    objectsMerge: vi.fn(async () => undefined),
    ...over.app,
  };
  const api = {
    fsWalk: vi.fn(async () => [
      { path: "coat.zip", name: "coat.zip", kind: "file", size: 2048 },
      { path: "coat", name: "coat", kind: "folder", size: 0 },
      { path: "notes.txt", name: "notes.txt", kind: "file", size: 1 },
    ]),
    objectSummaries: vi.fn(async () => [{ id: "a", name: "Lost hat", path: null, kind: null }]),
    ...over.api,
  };
  const work = {
    app: app as unknown as AppApi,
    api: api as unknown as Api,
    ask: { confirm } as unknown as Ask,
    archives: ["zip"],
    onReport,
    onChanged,
  };
  render(<Tidy work={work as never} commands={[]} onArrange={() => undefined} onOpen={() => undefined} />);
  return { app, api, confirm, onReport, onChanged };
}

test("empty folders are found on asking, and only the chosen ones are cleared", async () => {
  const { app, onReport } = show();
  expect(app.folderEmpty).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Find empty folders" }));
  fireEvent.click(await screen.findByLabelText("Choose old/older"));
  fireEvent.click(screen.getByRole("button", { name: "Clear away 1 folder" }));
  await waitFor(() => expect(app.folderClear).toHaveBeenCalledWith(["old"]));
  await waitFor(() => expect(onReport).toHaveBeenCalledWith(expect.objectContaining({ undo: "folder.clear" })));
  await waitFor(() => expect(app.folderEmpty).toHaveBeenCalledTimes(2));
});

test("only archives are asked about, and a spare one is recycled", async () => {
  const { app, confirm } = show();
  fireEvent.click(screen.getByRole("button", { name: "Find unpacked archives" }));
  await screen.findByText("coat.zip");
  expect(app.archiveUnpacked).toHaveBeenCalledWith(["coat.zip"]);
  fireEvent.click(screen.getByRole("button", { name: "Recycle 1 archive…" }));
  await waitFor(() => expect(app.fileRecycle).toHaveBeenCalledWith(["coat.zip"], true));
  expect(confirm.mock.calls[0]?.[0].body).toContain("The folders stay");
  expect(app.objectsMerge).not.toHaveBeenCalled();
});

test("an archive with an entry of its own gives it to its folder before it goes", async () => {
  const order: string[] = [];
  const { app } = show({
    app: {
      archiveUnpacked: async () => [{ ...SPARE, archive_object: "z", folder_object: "f" }],
      objectsMerge: vi.fn(async () => void order.push("merge")),
      fileRecycle: vi.fn(async (paths: readonly string[]) => {
        order.push("recycle");
        return { recycled: paths.length };
      }),
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Find unpacked archives" }));
  fireEvent.click(await screen.findByRole("button", { name: "Recycle 1 archive…" }));
  await waitFor(() => expect(order).toEqual(["merge", "recycle"]));
  expect(app.objectsMerge).toHaveBeenCalledWith("f", ["z"]);
  // And one undo gives back both.
  await waitFor(() => expect(app.deedGather).toHaveBeenCalledWith(7, "file.recycle"));
});

test("entries with no files are named before they are forgotten", async () => {
  const { app } = show();
  fireEvent.click(screen.getByRole("button", { name: "Find entries with no files" }));
  await screen.findByText("Lost hat");
  fireEvent.click(screen.getByRole("button", { name: "Forget 1 entry…" }));
  await waitFor(() => expect(app.objectsForget).toHaveBeenCalledWith(["a"]));
});

test("merging keeps the folder's entry unless told otherwise", async () => {
  const objectsMerge = vi.fn(async () => undefined);
  const onDone = vi.fn();
  render(
    <MergeDialog
      api={
        {
          objectSummaries: async () => [
            { id: "z", name: "coat.zip", path: "coat.zip", kind: "file" },
            { id: "f", name: "Coat", path: "coat", kind: "folder" },
          ],
        } as unknown as Api
      }
      app={{ objectsMerge } as unknown as AppApi}
      ids={["z", "f"]}
      onClose={() => undefined}
      onDone={onDone}
    />,
  );
  await screen.findByText("Coat");
  fireEvent.click(screen.getByRole("button", { name: "Make one entry" }));
  await waitFor(() => expect(objectsMerge).toHaveBeenCalledWith("f", ["z"]));
  expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ undo: "objects.merge" }));
});
