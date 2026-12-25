import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";

import type { Api, AppApi } from "../plugin-host/commands.js";
import type { Loaded } from "../plugin-host/loader.js";
import type { PreviewProps } from "../plugin-host/panel.js";
import type { Manifest } from "../plugin-host/types.js";
import { extensionOf, keyOf, pointedAt, previewFor, subjectOf, type Subject } from "./look.js";
import type { ObjectWork } from "./objectWork.js";
import { QuickLook, type Step } from "./QuickLook.js";

const LOOKER: Manifest = {
  id: "test.look",
  name: "Looker",
  contributes: { previews: { txt: "./text", zip: "./zip", bad: "./bad" } },
} as unknown as Manifest;

function Text({ name }: PreviewProps): React.JSX.Element {
  return <p>the text of {name}</p>;
}
function Zip({ onLook, looks }: PreviewProps): React.JSX.Element {
  return (
    <button onClick={() => onLook("in/a.txt", ["in/a.txt", "in/b.txt"])}>
      {looks("a.txt") ? "look inside" : "closed"} {looks("b.zip") ? "deep" : "shallow"}
    </button>
  );
}
function Bad(): React.JSX.Element {
  throw new Error("no good");
}

const loaded = [
  { manifest: LOOKER, modules: new Map([["./text", { default: Text }], ["./zip", { default: Zip }], ["./bad", { default: Bad }]]), failures: [] },
] as unknown as Loaded[];

afterEach(() => vi.restoreAllMocks());

function show(first: string, onScreen: readonly string[] = [first], api: object = {}) {
  const onOpen = vi.fn();
  const fileOpen = vi.fn(async () => undefined);
  const work = {
    api: { objectSummaries: async () => [], ...api } as unknown as Api,
    app: { fileOpen } as unknown as AppApi,
    plugins: [LOOKER],
    loaded,
    archives: ["zip"],
    onReport: vi.fn(),
  } as unknown as ObjectWork;
  function Page(): React.JSX.Element {
    const [steps, setSteps] = useState<readonly Step[]>([{ key: first }]);
    return (
      <>
        {onScreen.map((key) => (
          <div key={key} data-look={key}>
            <button data-look-by="">{key}</button>
          </div>
        ))}
        {steps.length > 0 && <QuickLook work={work} steps={steps} onSteps={setSteps} onOpen={onOpen} />}
      </>
    );
  }
  render(<Page />);
  return { onOpen, fileOpen };
}

const press = (key: string): void => void fireEvent.keyDown(document.activeElement ?? document.body, { key });

describe("a quick look", () => {
  test("a file is drawn by the plugin that knows its kind", () => {
    show("file:docs/readme.txt");
    expect(screen.getByRole("dialog", { name: "Quick look at readme.txt" })).toBeDefined();
    expect(screen.getByText("the text of readme.txt")).toBeDefined();
  });

  test("the arrow keys go through what is on the page, and stop at its ends", () => {
    show("file:a.txt", ["file:a.txt", "file:b.txt"]);
    press("ArrowLeft");
    expect(screen.getByText("the text of a.txt")).toBeDefined();
    press("ArrowRight");
    expect(screen.getByText("the text of b.txt")).toBeDefined();
    expect(screen.getByText("2 of 2")).toBeDefined();
    press("ArrowRight");
    expect(screen.getByText("the text of b.txt")).toBeDefined();
  });

  test("space puts it away and leaves the focus on what was looked at", () => {
    show("file:a.txt", ["file:a.txt", "file:b.txt"]);
    press("ArrowRight");
    press(" ");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.textContent).toBe("file:b.txt");
  });

  test("looking goes into an archive, along what is in it, and back out", async () => {
    const { fileOpen } = show("file:coat.zip");
    fireEvent.click(screen.getByRole("button", { name: "look inside shallow" }));
    expect(screen.getByText("the text of a.txt")).toBeDefined();
    press("ArrowRight");
    expect(screen.getByText("the text of b.txt")).toBeDefined();
    press("Enter");
    expect(fileOpen).toHaveBeenCalledWith("coat.zip", "in/b.txt");
    press("Backspace");
    expect(screen.getByRole("button", { name: "look inside shallow" })).toBeDefined();
  });

  test("a preview that breaks says whose it was and takes nothing with it", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    show("file:x.bad");
    expect(screen.getByText(/Looker could not draw this/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Close" })).toBeDefined();
  });

  test("a folder shows what it holds, folders first", async () => {
    show("folder:Hair", undefined, {
      fsWalk: async () => [
        { path: "a.txt", kind: "file", size: 10, mtime: null },
        { path: "tex", kind: "folder", size: null, mtime: null },
      ],
    });
    await screen.findByText("2 items");
    expect(screen.getAllByRole("listitem").map((at) => at.textContent)).toEqual(["tex", expect.stringContaining("a.txt")]);
    fireEvent.click(screen.getByRole("button", { name: /a\.txt/ }));
    expect(screen.getByText("the text of a.txt")).toBeDefined();
  });

  test("an object is looked at where it sits, and Enter opens its page", async () => {
    const { onOpen } = show("object:7", undefined, {
      objectSummaries: async () => [{ id: "7", name: "Coat", path: "coat.txt", kind: "file" }],
    });
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Quick look at Coat" })).toBeDefined());
    press("Enter");
    expect(onOpen).toHaveBeenCalledWith("7");
  });
});

describe("naming what can be looked at", () => {
  test("a subject comes back from its key, whatever is in its name", () => {
    const subjects: Subject[] = [
      { of: "object", id: "12" },
      { of: "file", path: "a:b/c.txt" },
      { of: "member", path: "x\n.zip", member: "y:z.txt" },
    ];
    for (const subject of subjects) expect(subjectOf(keyOf(subject))).toEqual(subject);
    expect(subjectOf("nothing")).toBeUndefined();
  });

  test("an extension is a file's, and a name inherited from nowhere is nobody's", () => {
    expect(extensionOf("a.b/readme")).toBe("");
    expect(extensionOf("a/Coat.TXT")).toBe("txt");
    expect(previewFor([LOOKER], "a/Coat.TXT")?.specifier).toBe("./text");
    expect(previewFor([LOOKER], "x.constructor")).toBeUndefined();
  });

  test("the space bar means what has the focus, and a box in it keeps the key", () => {
    render(
      <div data-look="file:a">
        <button data-look-by="">name</button>
        <input type="checkbox" aria-label="tick" />
      </div>,
    );
    screen.getByText("name").focus();
    expect(pointedAt()).toBe("file:a");
    screen.getByLabelText("tick").focus();
    expect(pointedAt()).toBeUndefined();
  });
});
