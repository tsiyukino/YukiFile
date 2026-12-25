/**
 * Making one entry of several, and choosing which one stays.
 *
 * Which stays matters where two disagree: it keeps what it says, and takes
 * from the others only what it has nothing for (`store::merge`).
 */

import { Dialog, FormControl, Radio, RadioGroup, Spinner, Stack } from "@primer/react";
import { InlineMessage } from "@primer/react/experimental";
import { useEffect, useState } from "react";

import { t, tn } from "../i18n/index.js";
import type { Api, AppApi, ObjectId, Summary } from "../plugin-host/commands.js";
import type { Report } from "./command.js";
import { describe } from "./problem.js";

export interface MergeProps {
  readonly api: Api;
  readonly app: AppApi;
  readonly ids: readonly ObjectId[];
  readonly onClose: () => void;
  readonly onDone: (report: Report) => void;
}

/** The likeliest to be the thing itself: a folder over the archive it came from. */
export function likeliest(rows: readonly Summary[]): ObjectId | undefined {
  return (rows.find((row) => row.kind === "folder") ?? rows.find((row) => row.path !== null) ?? rows[0])?.id;
}

export function MergeDialog({ api, app, ids, onClose, onDone }: MergeProps): React.JSX.Element {
  const [rows, setRows] = useState<readonly Summary[] | undefined>(undefined);
  const [stays, setStays] = useState<ObjectId | undefined>(undefined);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    api
      .objectSummaries(ids)
      .then((next) => {
        if (!live) return;
        setRows(next);
        setStays(likeliest(next));
      })
      .catch((error: unknown) => {
        if (live) setProblem(describe(error));
      });
    return () => {
      live = false;
    };
  }, [api, ids]);

  const nameOf = (row: Summary | undefined): string => row?.name ?? t("Untitled");
  const merge = (): void => {
    if (stays === undefined) return;
    setWorking(true);
    setProblem(undefined);
    app
      .objectsMerge(stays, ids.filter((id) => id !== stays))
      .then(() =>
        onDone({
          tone: "success",
          title: t("Made one entry: {name}", { name: nameOf(rows?.find((row) => row.id === stays)) }),
          undo: "objects.merge",
        }),
      )
      .catch((error: unknown) => {
        setProblem(describe(error));
        setWorking(false);
      });
  };

  return (
    <Dialog
      title={tn(ids.length, "Make one entry of 1", "Make one entry of {n}")}
      subtitle={t("The one that stays takes on where the others are, what they fit and what it has nothing for. No file is touched.")}
      width="large"
      onClose={onClose}
      footerButtons={[
        { buttonType: "default", content: t("Cancel"), onClick: onClose },
        { buttonType: "primary", content: t("Make one entry"), onClick: merge, disabled: working || stays === undefined },
      ]}
    >
      <Stack gap="normal">
        {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
        {!rows && !problem && <Spinner aria-label={t("Loading…")} />}
        {rows && (
          <RadioGroup name="stays" onChange={(value) => setStays(value ?? undefined)}>
            <RadioGroup.Label>{t("Which one stays?")}</RadioGroup.Label>
            {rows.map((row) => (
              <FormControl key={row.id}>
                <Radio value={row.id} checked={stays === row.id} />
                <FormControl.Label>{nameOf(row)}</FormControl.Label>
                {row.path && <FormControl.Caption>{row.path}</FormControl.Caption>}
              </FormControl>
            ))}
          </RadioGroup>
        )}
      </Stack>
    </Dialog>
  );
}
