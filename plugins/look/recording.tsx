/** Sound or video, with the webview's own controls. */

import { useEffect, useState } from "react";

import { t } from "../../src/i18n/index.js";
import type { PreviewProps } from "../../src/plugin-host/panel.js";
import "./look.css";

const SOUND: readonly string[] = ["mp3", "wav", "ogg", "flac", "m4a"];

export default function RecordingPreview({ url, name }: PreviewProps): React.JSX.Element {
  const [at, setAt] = useState<string | undefined>(undefined);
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
  }, []);

  if (failed) return <p className="yk-look-note">{t("This cannot be played here. Open it with another program instead.")}</p>;
  if (at === undefined) return <p className="yk-look-note">{t("Opening…")}</p>;
  const shared = { src: at, controls: true, "aria-label": name, onError: () => setFailed(true) };
  const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return (
    <div className="lk-recording">
      {SOUND.includes(extension) ? <audio {...shared} /> : <video {...shared} />}
    </div>
  );
}
