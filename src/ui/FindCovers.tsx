/**
 * The dialog that finds covers for the whole library (`coverHunt.ts`).
 *
 * Says what it will do before it does it, shows how far it got while it
 * runs, can be stopped, and says what it did. Nothing a person chose is
 * replaced, so running it twice is harmless: the second run looks only at
 * what the first could not cover.
 */

import { Button, Checkbox, Dialog, FormControl, ProgressBar, Stack, Text } from "@primer/react";
import { InlineMessage } from "@primer/react/experimental";
import { useRef, useState } from "react";

import { t } from "../i18n/index.js";
import type { Api, AppApi } from "../plugin-host/commands.js";
import { findCovers, type Hunted, type Progress } from "./coverHunt.js";
import { describe } from "./problem.js";

export interface FindCoversProps {
  readonly api: Api;
  readonly app: AppApi;
  readonly onClose: () => void;
  /** Covers were written: the grid should re-read. */
  readonly onChanged: () => void;
}

export function FindCovers({ api, app, onClose, onChanged }: FindCoversProps): React.JSX.Element {
  const [packages, setPackages] = useState(true);
  const [progress, setProgress] = useState<Progress | undefined>(undefined);
  const [result, setResult] = useState<Hunted | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [running, setRunning] = useState(false);
  const stop = useRef(false);

  const start = (): void => {
    stop.current = false;
    setRunning(true);
    setResult(undefined);
    setProblem(undefined);
    findCovers(api, app, { packages, stopped: () => stop.current, onProgress: setProgress })
      .then((done) => {
        setResult(done);
        if (done.found > 0) onChanged();
      })
      .catch((error: unknown) => setProblem(describe(error)))
      .finally(() => setRunning(false));
  };

  const percent = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  return (
    <Dialog
      title={t("Find covers")}
      subtitle={t("For everything that has no cover yet, a picture from inside it.")}
      width="large"
      onClose={() => {
        stop.current = true;
        onClose();
      }}
      footerButtons={
        running
          ? [{ buttonType: "danger", content: t("Stop"), onClick: () => (stop.current = true) }]
          : [
              { buttonType: "default", content: result ? t("Close") : t("Cancel"), onClick: onClose },
              { buttonType: "primary", content: result ? t("Look again") : t("Find covers"), onClick: start },
            ]
      }
    >
      <Stack gap="normal">
        <Text size="small">
          {t(
            "Each object without a cover is looked through: pictures in its folder, pictures in its archives, and, if ticked, the previews Unity stores in its packages. The picture named most like a cover wins; texture maps never do. A cover anyone chose, or a shop provided, is left alone.",
          )}
        </Text>
        <Text size="small" className="yk-muted">
          {t(
            "A cover found here is a guess: one a shop provides, fetched before or after, is shown instead, and a cover you pick yourself outranks both. A wrong guess can be cleared from the object's page.",
          )}
        </Text>

        <FormControl disabled={running}>
          <Checkbox checked={packages} onChange={(event) => setPackages(event.target.checked)} />
          <FormControl.Label>{t("Look inside Unity packages too")}</FormControl.Label>
          <FormControl.Caption>
            {t("Slower: a package is read through to find its previews. Most products have no other picture.")}
          </FormControl.Caption>
        </FormControl>

        {progress && (
          <Stack gap="condensed">
            <ProgressBar progress={percent} aria-label={t("How far it got")} />
            <Text size="small">
              {t("{done} of {total} looked at · {found} covers found", {
                done: progress.done,
                total: progress.total,
                found: progress.found,
              })}
            </Text>
            {running && progress.current && (
              <Text size="small" className="yk-muted">
                {t("Looking at {name}", { name: progress.current })}
              </Text>
            )}
          </Stack>
        )}

        {result && (
          <InlineMessage variant={result.found > 0 ? "success" : "warning"}>
            {saidOf(result)}
          </InlineMessage>
        )}

        {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      </Stack>
    </Dialog>
  );
}

/** What a hunt did, in sentences. */
export function saidOf(result: Hunted): string {
  const empty = result.looked - result.found - result.unreadable.length;
  return [
    ...(result.stopped ? [t("Stopped.")] : []),
    t("Found covers for {n} of {total}.", { n: result.found, total: result.looked }),
    ...(empty > 0 ? [t("{n} hold no picture that looks like a cover.", { n: empty })] : []),
    ...(result.unreadable.length > 0 ? [t("{n} could not be read.", { n: result.unreadable.length })] : []),
  ].join(" ");
}
