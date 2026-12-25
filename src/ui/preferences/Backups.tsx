/**
 * The copies of the library, and going back to one.
 *
 * Copies are made without being asked, so this page is mostly read once in a
 * bad moment. It says of each what tells it from the others -- when, why, how
 * much was in it -- and what going back does and does not touch.
 */

import { Button, IconButton, Label, Spinner } from "@primer/react";
import { HistoryIcon, TrashIcon } from "@primer/octicons-react";
import { useEffect, useState } from "react";

import { dayOf, t, timeOf, tn } from "../../i18n/index.js";
import type { AppApi, Backup } from "../../plugin-host/commands.js";
import type { Ask } from "../ask.js";
import type { Report } from "../command.js";
import { Section } from "../Section.js";
import type { Stored } from "../Settings.js";
import { sizeInWords } from "../words.js";

const WHY: Readonly<Record<Backup["why"], () => string>> = {
  daily: () => t("Daily"),
  update: () => t("Before an update"),
  restore: () => t("Before going back"),
  asked: () => t("Made by you"),
};

export interface BackupsProps {
  readonly app: AppApi;
  readonly ask: Ask;
  readonly stored: Stored;
  /** The library is another one now; everything on screen is out of date. */
  readonly onReopen: (report: Report) => void;
}

/** When a copy was made, to the minute. */
export function whenMade(at: number): string {
  return `${dayOf(at)} ${timeOf(at)}`;
}

export function Backups({ app, ask, stored, onReopen }: BackupsProps): React.JSX.Element {
  const { working, run } = stored;
  const [copies, setCopies] = useState<readonly Backup[] | undefined>(undefined);
  const load = async (): Promise<void> => setCopies(await app.backupList());

  // Through `run`, so that a refusal is said where the page says the others.
  useEffect(() => run(load), [app]);

  const restore = async (copy: Backup): Promise<void> => {
    const when = whenMade(copy.at);
    const sure = await ask.confirm({
      title: t("Go back to this copy?"),
      body: t(
        "Everything recorded since {when} goes: names, tags, covers, settings. Files on disk stay as they are. The library as it is now is copied first, so you can come back.",
        { when },
      ),
      action: t("Go back"),
      danger: true,
    });
    if (!sure) return;
    run(
      () => app.backupRestore(copy.name),
      () =>
        onReopen({
          tone: "success",
          title: t("The library is as it was: {when}", { when }),
          detail: t("If files were moved since, “Rescan disk” works out where they went."),
        }),
    );
  };

  const remove = async (copy: Backup): Promise<void> => {
    const sure = await ask.confirm({
      title: t("Delete this copy?"),
      body: t("The copy from {when} cannot be brought back. The library itself is not touched.", {
        when: whenMade(copy.at),
      }),
      action: t("Delete"),
      danger: true,
    });
    if (sure) run(() => app.backupRemove(copy.name).then(load));
  };

  return (
    <Section
      title={t("Backups")}
      detail={t(
        "What you told the library is copied once a day when it opens, and before anything large. The newest ten are kept, and one for each month before that.",
      )}
      end={
        <Button disabled={working} onClick={() => run(() => app.backupTake().then(load))}>
          {t("Back up now")}
        </Button>
      }
    >
      {!copies && <Spinner size="small" aria-label={t("Reading the backups")} />}
      {copies?.length === 0 && (
        <p className="yk-muted">{t("There are none yet. The first is made the next time this library opens.")}</p>
      )}
      {copies && copies.length > 0 && (
        <ul className="yk-edit-rows">
          {copies.map((copy) => (
            <li key={copy.name} className="yk-edit-row">
              <span className="yk-edit-row-text">
                {whenMade(copy.at)}{" "}
                <span className="yk-muted">
                  {copy.objects === null ? t("Unreadable") : tn(copy.objects, "{n} thing", "{n} things")} ·{" "}
                  {sizeInWords(copy.size)}
                </span>
              </span>
              <Label variant={copy.why === "asked" ? "accent" : "secondary"}>{WHY[copy.why]()}</Label>
              <Button
                size="small"
                leadingVisual={HistoryIcon}
                disabled={working || copy.objects === null}
                aria-label={t("Go back to {when}", { when: whenMade(copy.at) })}
                onClick={() => void restore(copy)}
              >
                {t("Go back…")}
              </Button>
              <IconButton
                icon={TrashIcon}
                size="small"
                variant="invisible"
                disabled={working}
                aria-label={t("Delete the copy from {when}", { when: whenMade(copy.at) })}
                onClick={() => void remove(copy)}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
