/**
 * A PDF, rendered.
 *
 * The first consumer of the viewer slot. It knows the object and it knows it
 * has a rectangle to draw in; it does not know whether that rectangle is
 * embedded in the page or covering the window, and nothing in what it receives
 * would tell it.
 *
 * # It renders a file it cannot read
 *
 * `api.fileUrl` returns a URL rather than bytes. pdf.js fetches it through the
 * webview, so the document goes from disk to a canvas without passing through
 * this plugin's JavaScript. A plugin that could read the bytes and also call
 * `importPropose` could encode what it read into what it proposes; this shape
 * removes the first half.
 */

import type { PanelProps } from "../../src/plugin-host/panel.js";
import { Pages } from "./pages.js";
import { sourceFor } from "./pdf.js";

export default function PdfViewer({ api, objectId }: PanelProps): React.JSX.Element {
  return <Pages of={objectId} source={async () => sourceFor(api, await api.objectFlat(objectId))} />;
}
