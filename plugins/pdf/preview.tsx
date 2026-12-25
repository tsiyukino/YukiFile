/** A PDF looked at in passing: the same pages, found by path. */

import type { PreviewProps } from "../../src/plugin-host/panel.js";
import { Pages } from "./pages.js";
import { describe } from "./pdf.js";

export default function PdfPreview({ at, url }: PreviewProps): React.JSX.Element {
  return (
    <div style={{ height: "100%", overflow: "auto", padding: "var(--base-size-12)" }}>
      <Pages
        of={`${at.path}\n${at.member ?? ""}`}
        source={() =>
          url().then(
            (found) => ({ url: found }),
            (thrown: unknown) => ({ problem: describe(thrown) }),
          )
        }
      />
    </div>
  );
}
