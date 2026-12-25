/**
 * A PDF's pages, one at a time.
 *
 * Shared by the viewer on an object's page and the quick look at a file: the
 * one starts from an object and the other from a path, and both end with a
 * URL.
 */

import { Button, Spinner, Stack, Text } from "@primer/react";
import { useEffect, useRef, useState } from "react";

import { t } from "../../src/i18n/index.js";
import { clampPage, isProblem, type Source } from "./pdf.js";

export interface PagesProps {
  /** What the document is found by; another one starts over. */
  readonly of: string;
  /** Where to render it from, or why it cannot be. */
  readonly source: () => Promise<Source>;
}

export function Pages({ of, source: find }: PagesProps): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let current = true;
    // The loading task owns the worker, so destroying it is what frees
    // the document. `PDFDocumentProxy` has no destroy of its own.
    let loading: { destroy: () => Promise<void> } | undefined;

    const draw = async (): Promise<void> => {
      setBusy(true);

      const source = await find();
      if (!current) return;

      if (isProblem(source)) {
        setProblem(source.problem);
        setBusy(false);
        return;
      }

      // Imported here rather than at the top so the several megabytes of
      // pdf.js load when somebody opens a PDF, not when the application
      // starts. A viewer nobody opened should cost nothing.
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.mjs",
        import.meta.url,
      ).toString();

      try {
        const task = pdfjs.getDocument({ url: source.url });
        loading = task;
        const opened = await task.promise;
        if (!current) return;

        setPages(opened.numPages);

        const shown = await opened.getPage(clampPage(page, opened.numPages));
        const target = canvas.current;
        if (!current || !target) return;

        const viewport = shown.getViewport({ scale: 1.5 });
        target.width = viewport.width;
        target.height = viewport.height;

        const context = target.getContext("2d");
        if (!context) {
          setProblem(t("This window cannot draw a PDF."));
          return;
        }

        await shown.render({ canvas: target, canvasContext: context, viewport }).promise;
      } catch (thrown) {
        if (current) setProblem(String(thrown));
      } finally {
        if (current) setBusy(false);
      }
    };

    void draw();

    return () => {
      current = false;
      // A task left open holds its worker and its buffers. Closing a viewer
      // should not cost memory for the life of the session.
      void loading?.destroy();
    };
    // `find` is rebuilt every render, and `of` says when it finds another.
  }, [of, page]);

  if (problem) return <Text size="small">{problem}</Text>;

  return (
    <Stack gap="condensed">
      <Stack direction="horizontal" gap="condensed" align="center">
        <Button disabled={page <= 1 || busy} onClick={() => setPage((n) => n - 1)}>
          {t("Previous page")}
        </Button>
        <Text size="small">
          {pages > 0 ? t("page {page} of {pages}", { page, pages }) : t("Opening…")}
        </Text>
        <Button disabled={page >= pages || busy} onClick={() => setPage((n) => n + 1)}>
          {t("Next page")}
        </Button>
        {busy && <Spinner size="small" aria-label={t("Rendering the page")} />}
      </Stack>

      <canvas ref={canvas} style={{ maxWidth: "100%" }} />
    </Stack>
  );
}
