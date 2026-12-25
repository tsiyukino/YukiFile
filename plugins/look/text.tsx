/** A text file, whatever encoding it was written in. */

import { useEffect, useState } from "react";

import { t } from "../../src/i18n/index.js";
import type { PreviewProps } from "../../src/plugin-host/panel.js";
import { sizeInWords } from "../../src/ui/words.js";
import { readSome, textOf, type Text } from "./read.js";
import "./look.css";

/** What is read of a file that is only being looked at. */
const MOST = 512 * 1024;

export default function TextPreview({ url }: PreviewProps): React.JSX.Element {
  const [read, setRead] = useState<(Text & { readonly cut: boolean }) | "failed" | undefined>(undefined);

  useEffect(() => {
    let live = true;
    url()
      .then((at) => readSome(at, MOST))
      .then(
        ({ bytes, cut }) => {
          if (live) setRead({ ...textOf(bytes, cut), cut });
        },
        () => {
          if (live) setRead("failed");
        },
      );
    return () => {
      live = false;
    };
  }, []);

  if (read === undefined) return <p className="yk-look-note">{t("Opening…")}</p>;
  if (read === "failed") return <p className="yk-look-note">{t("This file could not be read.")}</p>;
  if (read.text.trim() === "") return <p className="yk-look-note">{t("The file is empty.")}</p>;
  return (
    <>
      <pre className="lk-text">{read.text}</pre>
      {(read.cut || read.encoding !== "utf-8") && (
        <p className="lk-foot">
          {[
            read.encoding === "utf-8" ? "" : t("Read as {encoding}", { encoding: read.encoding.toUpperCase() }),
            read.cut ? t("The first {size} of it.", { size: sizeInWords(MOST) }) : "",
          ]
            .filter((part) => part !== "")
            .join(" · ")}
        </p>
      )}
    </>
  );
}
