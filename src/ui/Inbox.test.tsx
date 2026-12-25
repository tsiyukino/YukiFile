import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Download } from "../plugin-host/commands.js";
import type { Manifest } from "../plugin-host/types.js";
import type { Command } from "./command.js";
import { habitsFrom, kindsOf, USUAL, whatFollows } from "./downloads.js";
import { Inbox } from "./Inbox.js";
import type { ObjectWork } from "./objectWork.js";

const download = (name: string, over: Partial<Download> = {}): Download => ({
  name,
  path: `/downloads/${name}`,
  kind: "file",
  size: 2048,
  at: Date.now(),
  ...over,
});

const DOWNLOADS = [
  download("Velvet Overture.zip"),
  download("Night Garden (1).zip"),
  download("holiday.mp4"),
  download("Half of it.zip.crdownload"),
  download("Harbor Hoodie", { kind: "folder", size: null }),
];

function world({ how, scans = 1, items = DOWNLOADS }: { how?: string; scans?: number; items?: Download[] } = {}) {
  const api = {
    pathList: vi.fn(async () => [{ path: "Clothing/Night Garden.zip", object: "1" }]),
    settingGet: vi.fn(async () => how ?? null),
  };
  const app = {
    inboxList: vi.fn(async () => ({ folder: "/downloads", there: true, items })),
    inboxHeld: vi.fn(async (names: string[]) => names.map((name) => (name.startsWith("Night") ? "Clothing/Night Garden.zip" : null))),
    settingSet: vi.fn(async () => undefined),
    fileBring: vi.fn(async (from: string[], into: string) => from.map((path) => `${into}/${path.split("/").pop()}`)),
    archiveUnpack: vi.fn(async () => ({ folders: [], failed: [] as [string, unknown][] })),
    objectCreate: vi.fn(async () => "9"),
    deedList: async () => [],
    deedGather: vi.fn(async () => true),
  };
  const run = vi.fn();
  const work = {
    api,
    app,
    ask: { folder: vi.fn(async () => "Clothing") },
    plugins: [] as Manifest[],
    archives: ["zip"],
    onReport: vi.fn(),
    onChanged: vi.fn(),
  };
  const offers = Array.from({ length: scans }, (_, n) => ({ key: `scan${n}`, label: `Scan ${n}`, run }) as unknown as Command);
  render(<Inbox work={work as unknown as ObjectWork} dialogs={{ pickFolder: async () => "/elsewhere" }} generation={0} scans={offers} />);
  return { app, work, run };
}

describe("what is offered", () => {
  test("is the kinds of thing the library holds, finished, and not in it yet", async () => {
    world();
    expect(await screen.findByRole("checkbox", { name: "Velvet Overture.zip" })).toBeDefined();
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Night Garden (1).zip" })).toBeNull());
    expect(screen.queryByRole("checkbox", { name: "holiday.mp4" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /crdownload/ })).toBeNull();
  });

  test("and everything else when asked, with what is here already marked", async () => {
    world();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Show everything" }));
    expect(screen.getByRole("checkbox", { name: "holiday.mp4" })).toBeDefined();
    expect(await screen.findByText("Already here")).toBeDefined();
  });

  test("coming back to the window looks again, without reading what is known to be here", async () => {
    const { app } = world();
    await screen.findByRole("checkbox", { name: "Velvet Overture.zip" });
    await waitFor(() => expect(app.inboxHeld).toHaveBeenCalledTimes(1));
    fireEvent.focus(window);
    await waitFor(() => expect(app.inboxHeld).toHaveBeenCalledTimes(2));
    expect(app.inboxHeld.mock.lastCall?.[0]).not.toContain("Night Garden (1).zip");
  });
});

describe("bringing in", () => {
  const pick = async (): Promise<void> => {
    fireEvent.click(await screen.findByRole("checkbox", { name: "Velvet Overture.zip" }));
  };
  const go = (): void => void fireEvent.click(screen.getByRole("button", { name: "Bring in 1 item" }));

  test("moves what was chosen, then runs the one scan there is", async () => {
    const { app, run } = world({ how: JSON.stringify({ into: "Clothing" }) });
    await pick();
    go();
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(app.fileBring).toHaveBeenCalledWith(["/downloads/Velvet Overture.zip"], "Clothing", "move");
    expect(app.archiveUnpack).not.toHaveBeenCalled();
    expect(app.objectCreate).not.toHaveBeenCalled();
  });

  test("an archive kept beside its folder is recorded first, so that the two are one entry", async () => {
    const { app } = world({ how: JSON.stringify({ into: "Clothing", archives: "unpack", copy: true }) });
    await pick();
    go();
    await waitFor(() => expect(app.archiveUnpack).toHaveBeenCalledWith(["Clothing/Velvet Overture.zip"], false));
    expect(app.fileBring).toHaveBeenCalledWith(expect.anything(), "Clothing", "copy");
    expect(app.objectCreate).toHaveBeenCalledWith({ paths: [{ path: "Clothing/Velvet Overture.zip", kind: "file" }] });
    await waitFor(() => expect(app.deedGather).toHaveBeenCalledWith(0, "file.bring"));
  });

  test("what cannot be unpacked is said, and no scan pretends all went well", async () => {
    const { app, work, run } = world({ how: JSON.stringify({ archives: "swap" }) });
    app.archiveUnpack.mockResolvedValue({ folders: [], failed: [["Velvet Overture.zip", { kind: "locked", detail: "Velvet Overture.zip" }]] });
    await pick();
    go();
    await waitFor(() => expect(work.onReport).toHaveBeenCalledWith(expect.objectContaining({ tone: "critical" })));
    expect(run).not.toHaveBeenCalled();
  });

  test("a choice is kept for next time", async () => {
    const { app } = world();
    await pick();
    fireEvent.click(screen.getByRole("button", { name: "Into the library root" }));
    await waitFor(() => expect(app.settingSet).toHaveBeenCalledWith("inbox.how", expect.stringContaining('"into":"Clothing"')));
  });
});

describe("the choices", () => {
  test("a stored one that does not read is the usual one", () => {
    expect(habitsFrom("not json")).toEqual(USUAL);
    expect(habitsFrom('{"archives":"burn","into":4}')).toEqual(USUAL);
  });

  test("with several scans nobody is made to guess: each becomes an entry until one is chosen", () => {
    const [one, two] = [{ key: "a" }, { key: "b" }];
    expect(whatFollows(USUAL, [one])).toBe("a");
    expect(whatFollows(USUAL, [one, two])).toBe("entry");
    expect(whatFollows({ ...USUAL, then: "b" }, [one, two])).toBe("b");
    expect(whatFollows({ ...USUAL, then: "gone" }, [one, two])).toBe("entry");
    expect(whatFollows({ ...USUAL, then: "" }, [one])).toBe("");
  });

  test("folders belong when the library has some", () => {
    expect(kindsOf([{ path: "Clothing/dress.zip", object: "1" }], []).folders).toBe(false);
    expect(kindsOf([{ path: "Clothing/dress", object: "1" }], []).folders).toBe(true);
  });
});
