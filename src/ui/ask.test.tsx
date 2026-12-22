import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import type { Api } from "../plugin-host/commands.js";
import { useAsk } from "./ask.js";

test("a question for a name can be typed into at once, and Enter answers it", async () => {
  const answered = vi.fn();
  function Asking(): React.JSX.Element {
    const { ask, element } = useAsk({} as Api);
    const start = (): void => void ask.text({ title: "Rename", label: "New name", value: "Hood.zip", action: "Rename" }).then(answered);
    return (
      <>
        <button onClick={start}>start</button>
        {element}
      </>
    );
  }
  render(<Asking />);
  fireEvent.click(screen.getByText("start"));
  const box = (await screen.findByLabelText("New name")) as HTMLInputElement;
  await waitFor(() => expect(document.activeElement).toBe(box));
  // The extension is left out of what typing replaces.
  expect(box.value.slice(box.selectionStart ?? 0, box.selectionEnd ?? 0)).toBe("Hood");
  fireEvent.change(box, { target: { value: "Cape.zip" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(answered).toHaveBeenCalledWith("Cape.zip"));
});
