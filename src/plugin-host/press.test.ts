import { afterEach, describe, expect, test, vi } from "vitest";

import type { Api, AppApi } from "./commands.js";
import { openAllowed, pressedApiFor, pressFor } from "./press.js";

const api = {} as Api;

describe("opening files inside a press", () => {
  test("only the kinds of file the manifest named", async () => {
    const fileOpen = vi.fn(async () => undefined);
    const pressed = pressedApiFor(api, { fileOpen } as unknown as AppApi, { opens: ["unitypackage"] });

    await pressed.fileOpen("Hair/bob.zip", "bob.unitypackage");
    expect(fileOpen).toHaveBeenCalledWith("Hair/bob.zip", "bob.unitypackage");

    // The member is what would run, so the member is what is checked.
    await expect(pressed.fileOpen("Hair/bob.zip", "setup.exe")).rejects.toThrow("setup.exe");
    await expect(pressed.fileOpen("setup.exe")).rejects.toThrow("setup.exe");
    expect(fileOpen).toHaveBeenCalledTimes(1);
  });

  test("a name with no extension, or one nobody named, is refused", () => {
    expect(openAllowed(["pdf"], "README")).toBe(false);
    expect(openAllowed([], "a.pdf")).toBe(false);
    expect(openAllowed(["pdf"], "A.PDF")).toBe(true);
  });
});

describe("what counts as a press", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("drawing is not one", async () => {
    vi.stubGlobal("navigator", { userActivation: { isActive: false } });
    const work = vi.fn(async () => 1);
    await expect(pressFor(api, {} as AppApi, {})(work)).rejects.toThrow("press");
    expect(work).not.toHaveBeenCalled();
  });

  test("a click is", async () => {
    vi.stubGlobal("navigator", { userActivation: { isActive: true } });
    await expect(pressFor(api, {} as AppApi, {})(async () => 7)).resolves.toBe(7);
  });
});
