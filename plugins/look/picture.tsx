/** A picture, as large as there is room for, or at its own size when pressed. */

import { useEffect, useState } from "react";

import { t } from "../../src/i18n/index.js";
import type { PreviewProps } from "../../src/plugin-host/panel.js";
import "./look.css";

export default function PicturePreview({ url, name }: PreviewProps): React.JSX.Element {
  const [at, setAt] = useState<string | undefined>(undefined);
  const [size, setSize] = useState<{ readonly width: number; readonly height: number } | undefined>(undefined);
  const [whole, setWhole] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    url().then(
      (next) => {
        if (live) setAt(next);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
    // The window draws a new one of these for another file.
  }, []);

  if (failed) return <p className="yk-look-note">{t("This picture could not be drawn.")}</p>;
  if (at === undefined) return <p className="yk-look-note">{t("Opening…")}</p>;
  return (
    <>
      <div className="lk-picture" data-whole={whole}>
        <img
          src={at}
          alt={name}
          title={whole ? t("Actual size") : t("Fit")}
          onLoad={(event) => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          onError={() => setFailed(true)}
          onClick={() => setWhole((was) => !was)}
        />
      </div>
      {size && size.width > 0 && <p className="lk-foot">{t("{width} × {height}", { ...size })}</p>}
    </>
  );
}
