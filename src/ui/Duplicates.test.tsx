import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import type { AppApi } from "../plugin-host/commands.js";
import type { Ask } from "./ask.js";
import { Duplicates, sparesIn } from "./Duplicates.js";

const GROUP = { size: 2048, paths: ["a.zip", "copy/a.zip", "old/a.zip"] };

function show() {
  const app = {
    fileDuplicates: vi.fn(async () => ({ groups: [GROUP], wasted: 4096, unreadable: [] })),
    fileRecycle: vi.fn(async () => ({ recycled: 2, forgotten: 0 })),
  };
  const work = {
    app: app as unknown as AppApi,
    ask: { confirm: async () => true } as unknown as Ask,
    onReport: vi.fn(),
    onChanged: vi.fn(),
    archives: ["zip"],
  };
  render(<Duplicates app={work.app} work={work} />);
  return app;
}

test("the spare copies are every one but the first", () => {
  expect(sparesIn([GROUP])).toEqual(["copy/a.zip", "old/a.zip"]);
});

test("the last copy left cannot be chosen, whichever it is", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Find duplicates" }));
  fireEvent.click(await screen.findByLabelText("Recycle a.zip"));
  fireEvent.click(screen.getByLabelText("Recycle old/a.zip"));
  expect((screen.getByLabelText("Recycle copy/a.zip") as HTMLInputElement).disabled).toBe(true);
  expect(screen.getByText("stays")).toBeDefined();
});

test("the spares go to the recycle bin, and it looks again", async () => {
  const app = show();
  fireEvent.click(screen.getByRole("button", { name: "Find duplicates" }));
  fireEvent.click(await screen.findByRole("button", { name: "Choose the spare copies" }));
  fireEvent.click(screen.getByRole("button", { name: "Recycle 2 files…" }));
  await waitFor(() => expect(app.fileRecycle).toHaveBeenCalledWith(["copy/a.zip", "old/a.zip"], true));
  await waitFor(() => expect(app.fileDuplicates).toHaveBeenCalledTimes(2));
});
