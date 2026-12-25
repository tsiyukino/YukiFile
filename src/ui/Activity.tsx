/**
 * What was done to the library lately, each with its own way back.
 *
 * Ctrl Z is for the last thing. This is for "I moved something an hour ago
 * and have done twenty things since": the list is the memory a person does
 * not have to keep, and undoing one leaves the other nineteen alone.
 */

import { Button, Label, Spinner, Text } from "@primer/react";
import { Blankslate, InlineMessage } from "@primer/react/experimental";
import { useEffect, useState } from "react";

import { dayOf, t, timeOf } from "../i18n/index.js";
import type { AppApi, Deed, ObjectId } from "../plugin-host/commands.js";
import { objectOf, tell } from "./deeds.js";
import { PageHead } from "./PageHead.js";
import { describe } from "./problem.js";

/** How many are read at a time. */
const PAGE = 50;

export interface ActivityProps {
  readonly app: AppApi;
  /** Changes when the library does. */
  readonly generation: number;
  readonly onFlip: (deed: Deed) => Promise<void>;
  readonly onOpen: (id: ObjectId) => void;
}

/** Deeds in runs of one day, newest first. */
export function byDay(deeds: readonly Deed[], now?: number): Array<{ readonly day: string; readonly deeds: readonly Deed[] }> {
  const days: Array<{ day: string; deeds: Deed[] }> = [];
  for (const deed of deeds) {
    const day = dayOf(deed.at, now);
    const last = days[days.length - 1];
    if (last?.day === day) last.deeds.push(deed);
    else days.push({ day, deeds: [deed] });
  }
  return days;
}

export function Activity({ app, generation, onFlip, onOpen }: ActivityProps): React.JSX.Element {
  const [deeds, setDeeds] = useState<readonly Deed[] | undefined>(undefined);
  const [wanted, setWanted] = useState(PAGE);
  const [flipping, setFlipping] = useState<number | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    app
      .deedList(null, wanted)
      .then((next) => {
        if (live) setDeeds(next);
      })
      .catch((error: unknown) => {
        if (live) setProblem(describe(error));
      });
    return () => {
      live = false;
    };
  }, [app, generation, wanted]);

  const flip = (deed: Deed): void => {
    setFlipping(deed.id);
    void onFlip(deed).finally(() => setFlipping(undefined));
  };

  return (
    <div>
      <PageHead
        title={t("Recent changes")}
        detail={t("Everything done to the library, and the way back. Ctrl+Z undoes the last of it.")}
      />
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      {!deeds && !problem && <Spinner aria-label={t("Reading what was done")} />}
      {deeds?.length === 0 && (
        <div className="yk-empty">
          <Blankslate>
            <Blankslate.Heading>{t("Nothing was done yet")}</Blankslate.Heading>
            <Blankslate.Description>
              {t("Moving, renaming, tagging, importing: each is listed here with a button to undo it.")}
            </Blankslate.Description>
          </Blankslate>
        </div>
      )}
      {byDay(deeds ?? []).map(({ day, deeds: done }) => (
        <section key={day} className="yk-deeds" aria-label={day}>
          <h2 className="yk-deeds-day">{day}</h2>
          <ul>
            {done.map((deed) => (
              <Row key={deed.id} deed={deed} busy={flipping === deed.id} onFlip={() => flip(deed)} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      ))}
      {deeds && deeds.length === wanted && wanted < 200 && (
        <Button onClick={() => setWanted((n) => Math.min(200, n + PAGE))}>{t("Show older")}</Button>
      )}
    </div>
  );
}

function Row({
  deed,
  busy,
  onFlip,
  onOpen,
}: {
  readonly deed: Deed;
  readonly busy: boolean;
  readonly onFlip: () => void;
  readonly onOpen: (id: ObjectId) => void;
}): React.JSX.Element {
  const { icon: Icon, title, detail } = tell(deed);
  const object = objectOf(deed);
  const undone = deed.undone !== null;
  return (
    <li className="yk-deed" data-undone={undone ? "true" : undefined}>
      <Icon />
      <div className="yk-deed-text">
        {object === undefined ? (
          <span className="yk-deed-title">{title}</span>
        ) : (
          <button type="button" className="yk-deed-title" onClick={() => onOpen(object)}>
            {title}
          </button>
        )}
        {detail && <span className="yk-muted">{detail}</span>}
      </div>
      {undone && <Label>{t("Undone")}</Label>}
      <Text size="small" className="yk-muted">
        {timeOf(deed.at)}
      </Text>
      {deed.reversible ? (
        <Button size="small" loading={busy} onClick={onFlip} aria-label={`${undone ? t("Redo") : t("Undo")}: ${title}`}>
          {undone ? t("Redo") : t("Undo")}
        </Button>
      ) : (
        <span className="yk-muted yk-deed-kept">{t("Too large to undo")}</span>
      )}
    </li>
  );
}
