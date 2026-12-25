import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";

import type { Api, AppApi, Entry, KnownPath } from "../plugin-host/commands.js";
import type { Ask } from "./ask.js";
import type { Dialogs } from "./desktop.js";
import { Files } from "./Files.js";

/** One entry as `fs.walk` reports it, named relative to the directory walked. */
function entry(name: string, kind: "file" | "folder" = "file", size = 2048): Entry {
  return { path: name, kind, size: kind === "file" ? size : null, mtime: null };
}

/**
 * A disk with a root and one folder, and a library holding some of it.
 *
 * `fsWalk` answers by directory the way the real one does: a bare name for
 * whatever sits inside what was walked.
 */
function diskApi(known: KnownPath[] = [], fsWalk?: Api["fsWalk"]): {
  api: Api;
  fsWalk: ReturnType<typeof vi.fn>;
} {
  const walk = vi.fn(
    fsWalk ??
      (async (under: string | null) => {
        if (under === null) return [entry("Clothing", "folder"), entry("notes.txt")];
        if (under === "Clothing") return [entry("outfit.zip"), entry("Amber Parlor", "folder")];
        return [];
      }),
  );
  return {
    api: { fsWalk: walk, pathList: async () => known } as unknown as Api,
    fsWalk: walk,
  };
}

interface Over {
  onSelect?: (id: string) => void;
  onAdd?: (at: unknown) => void;
  onArrange?: (mode: string, paths: readonly string[]) => void;
  app?: Partial<Record<keyof AppApi, unknown>>;
  ask?: Partial<Ask>;
  dialogs?: Partial<Dialogs>;
}

function show(api: Api, over: Over = {}) {
  const onChanged = vi.fn();
  const onReport = vi.fn();
  function Page(): React.JSX.Element {
    const [trail, setTrail] = useState<readonly string[]>([]);
    return (
      <Files
        api={api}
        work={{ app: (over.app ?? {}) as AppApi, ask: (over.ask ?? {}) as Ask, onChanged, onReport, archives: ["zip"] }}
        dialogs={(over.dialogs ?? {}) as Dialogs}
        generation={0}
        trail={trail}
        onTrail={setTrail}
        onSelect={over.onSelect ?? (() => undefined)}
        onAdd={over.onAdd ?? (() => undefined)}
        onArrange={over.onArrange ?? (() => undefined)}
      />
    );
  }
  render(<Page />);
  return { onChanged, onReport };
}

describe("listing a folder", () => {
  test("one level is asked for, not the tree", async () => {
    const { api, fsWalk } = diskApi();
    show(api);

    await screen.findByText("Clothing");
    expect(fsWalk).toHaveBeenCalledWith(null, 1);
  });

  test("a recorded entry is marked and counted", async () => {
    show(diskApi([{ path: "notes.txt", object: "7" }]).api);

    await screen.findByText("notes.txt");
    expect(screen.getByText("recorded")).toBeDefined();
    expect(screen.getByText("2 items, 1 recorded")).toBeDefined();
  });

  test("an empty folder says so rather than showing nothing", async () => {
    show(diskApi([], async () => []).api);

    expect(await screen.findByText(/This folder is empty/)).toBeDefined();
  });

  test("a refusal is shown in words", async () => {
    show(
      diskApi([], async () => {
        throw { kind: "unreadable", detail: "Clothing" };
      }).api,
    );

    expect(await screen.findByText("Clothing could not be read")).toBeDefined();
  });
});

describe("walking the folders", () => {
  test("a folder is entered, and its rows are marked against the joined path", async () => {
    // Inside `Clothing` the walk reports `outfit.zip`; the library holds
    // `Clothing/outfit.zip`. Compared unjoined, nothing below the root is
    // ever recognised.
    const { api, fsWalk } = diskApi([{ path: "Clothing/outfit.zip", object: "3" }]);
    const onAdd = vi.fn();
    show(api, { onAdd });

    fireEvent.click(await screen.findByRole("button", { name: "Clothing" }));

    await screen.findByText("outfit.zip");
    expect(fsWalk).toHaveBeenLastCalledWith("Clothing", 1);
    expect(screen.getByText("recorded")).toBeDefined();
    // Looking inside is not asking to add it.
    expect(onAdd).not.toHaveBeenCalled();
  });

  test("the trail leads back up", async () => {
    show(diskApi().api);

    fireEvent.click(await screen.findByRole("button", { name: "Clothing" }));
    await screen.findByText("outfit.zip");
    fireEvent.click(screen.getByText("Library root"));

    expect(await screen.findByText("notes.txt")).toBeDefined();
  });
});

describe("choosing a file", () => {
  test("a new one is offered to the library, with its full path and kind", async () => {
    const onAdd = vi.fn();
    show(diskApi().api, { onAdd });

    fireEvent.click(await screen.findByRole("button", { name: "Clothing" }));
    fireEvent.click(await screen.findByRole("button", { name: "outfit.zip" }));

    expect(onAdd).toHaveBeenCalledWith({ path: "Clothing/outfit.zip", kind: "file" });
  });

  test("a recorded one opens its object instead", async () => {
    const onAdd = vi.fn();
    const onSelect = vi.fn();
    show(diskApi([{ path: "notes.txt", object: "7" }]).api, { onAdd, onSelect });

    fireEvent.click(await screen.findByRole("button", { name: "notes.txt" }));

    expect(onSelect).toHaveBeenCalledWith("7");
    expect(onAdd).not.toHaveBeenCalled();
  });
});

describe("hiding what is recorded", () => {
  test("leaves only what could be added, and still counts the folder", async () => {
    show(diskApi([{ path: "notes.txt", object: "7" }]).api);

    await screen.findByText("notes.txt");
    fireEvent.click(screen.getByLabelText("Hide recorded"));

    expect(screen.queryByText("notes.txt")).toBeNull();
    expect(screen.getByText("Clothing")).toBeDefined();
    expect(screen.getByText("2 items, 1 recorded")).toBeDefined();
  });
});

describe("changing files", () => {
  test("a right click offers what can be done, and renaming asks first", async () => {
    const fileRename = vi.fn(async () => "log.txt");
    const { onChanged } = show(diskApi().api, { app: { fileRename }, ask: { text: async () => "log.txt" } });

    fireEvent.contextMenu(await screen.findByText("notes.txt"));
    fireEvent.click(await screen.findByText("Rename on disk…"));

    await waitFor(() => expect(fileRename).toHaveBeenCalledWith("notes.txt", "log.txt"));
    expect(onChanged).toHaveBeenCalled();
  });

  test("what is ticked goes to the recycle bin only when the person is sure", async () => {
    const fileRecycle = vi.fn(async () => ({ recycled: 1, forgotten: 0 }));
    const confirm = vi.fn(async () => false);
    show(diskApi().api, { app: { fileRecycle }, ask: { confirm } });

    fireEvent.click(await screen.findByLabelText("Select notes.txt"));
    fireEvent.click(screen.getByRole("button", { name: "Move to recycle bin…" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(fileRecycle).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Move to recycle bin…" }));
    await waitFor(() => expect(fileRecycle).toHaveBeenCalledWith(["notes.txt"], true));
  });

  test("files are brought into the folder shown", async () => {
    const fileBring = vi.fn(async () => ["Clothing/new.zip"]);
    show(diskApi().api, { app: { fileBring }, dialogs: { pickFiles: async () => ["C:/Downloads/new.zip"] } });

    fireEvent.click(await screen.findByRole("button", { name: "Clothing" }));
    await screen.findByText("outfit.zip");
    fireEvent.click(screen.getByRole("button", { name: "Bring in" }));
    fireEvent.click(await screen.findByText("Files…"));

    await waitFor(() => expect(fileBring).toHaveBeenCalledWith(["C:/Downloads/new.zip"], "Clothing", "copy"));
  });
});
