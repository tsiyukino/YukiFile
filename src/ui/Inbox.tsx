/**
 * What was downloaded lately, to be picked from.
 *
 * The other way in is dragging files onto the window, which means finding
 * them first. This finds them: the folder downloads land in, the newest at
 * the top, only the kinds of thing this library is made of, and the ones it
 * has already told apart by their content rather than their name.
 *
 * Read again whenever the window is come back to, since what a person did in
 * between is download something.
 */

import { Button, Checkbox, FormControl, Label, Select, Spinner, Text } from "@primer/react";
import { Blankslate, InlineMessage } from "@primer/react/experimental";
import { FileDirectoryFillIcon, FileDirectoryIcon, FileIcon, GearIcon } from "@primer/octicons-react";
import { useEffect, useRef, useState } from "react";

import { dayOf, t, timeOf, tn } from "../i18n/index.js";
import type { Download, Inbox as Found } from "../plugin-host/commands.js";
import type { Command } from "./command.js";
import type { Dialogs } from "./desktop.js";
import { HABITS, habitsFrom, INBOX, isFinished, isOneOf, kindsOf, USUAL, whatFollows, type Habits, type Kinds } from "./downloads.js";
import { bringDownloads, isArchive } from "./fileWork.js";
import type { ObjectWork } from "./objectWork.js";
import { PageHead } from "./PageHead.js";
import { describe } from "./problem.js";
import { sizeInWords } from "./words.js";

export interface InboxProps {
  readonly work: ObjectWork;
  readonly dialogs: Pick<Dialogs, "pickFolder">;
  /** Changes when the library does. */
  readonly generation: number;
  /** What the plugins do with a library that took something in. */
  readonly scans: readonly Command[];
}

/** How many rows are drawn before asking. */
const FEW = 40;

/** One download as it is now: the same name downloaded again is another. */
function stamp({ path, size, at }: Download): string {
  return `${path}\n${size}\n${at}`;
}

interface Read {
  readonly found: Found | undefined;
  readonly kinds: Kinds | undefined;
  /** Where in the library a download already is, by its stamp. */
  readonly held: ReadonlyMap<string, string>;
  readonly problem: string | undefined;
  readonly again: () => void;
}

function useInbox({ api, app, plugins }: ObjectWork, generation: number): Read {
  const [found, setFound] = useState<Found | undefined>(undefined);
  const [kinds, setKinds] = useState<Kinds | undefined>(undefined);
  const [held, setHeld] = useState<ReadonlyMap<string, string>>(new Map());
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [turn, setTurn] = useState(0);
  const again = (): void => setTurn((n) => n + 1);
  // What is known to be here is not read whole again on every look.
  const known = useRef(held);
  known.current = held;

  useEffect(() => {
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, []);

  useEffect(() => {
    let live = true;
    const read = async (): Promise<void> => {
      const [inbox, paths] = await Promise.all([app.inboxList(), api.pathList()]);
      if (!live) return;
      setProblem(undefined);
      setFound(inbox);
      setKinds(kindsOf(paths, plugins));
      const unsure = inbox.items.filter((item) => item.kind === "file" && !known.current.has(stamp(item)));
      if (unsure.length === 0) return;
      const answers = await app.inboxHeld(unsure.map((item) => item.name));
      if (!live) return;
      setHeld(
        (before) =>
          new Map([
            ...before,
            ...unsure.flatMap((item, n): [string, string][] => {
              const at = answers[n];
              return at ? [[stamp(item), at]] : [];
            }),
          ]),
      );
    };
    read().catch((error: unknown) => {
      if (live) setProblem(describe(error));
    });
    return () => {
      live = false;
    };
  }, [api, app, generation, turn]);

  return { found, kinds, held, problem, again };
}

export function Inbox({ work, dialogs, generation, scans }: InboxProps): React.JSX.Element {
  const { api, app, ask, onReport } = work;
  const { found, kinds, held, problem, again } = useInbox(work, generation);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [everything, setEverything] = useState(false);
  const [all, setAll] = useState(false);
  const [habits, setHabits] = useState<Habits>(USUAL);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .settingGet(HABITS)
      .then((stored) => setHabits(habitsFrom(stored)))
      .catch(() => undefined);
  }, [api]);

  /** Choose, and remember: the next lot most likely goes the same way. */
  const choose = (next: Partial<Habits>): void => {
    const now = { ...habits, ...next };
    setHabits(now);
    app.settingSet(HABITS, JSON.stringify(now)).catch(() => undefined);
  };

  const finished = found?.items.filter(isFinished) ?? [];
  const fitting = finished.filter((item) => everything || (kinds && isOneOf(item, kinds) && !held.has(stamp(item))));
  const shown = all ? fitting : fitting.slice(0, FEW);
  const chosen = shown.filter((item) => picked.has(stamp(item)));
  const packed = chosen.some((item) => isArchive(work, item.name));
  const size = chosen.reduce((sum, item) => sum + (item.size ?? 0), 0);

  const then = whatFollows(habits, scans);

  const toggle = (item: Download): void =>
    setPicked((before) => {
      const next = new Set(before);
      if (!next.delete(stamp(item))) next.add(stamp(item));
      return next;
    });

  const bring = async (): Promise<void> => {
    setBusy(true);
    const done = await bringDownloads(work, chosen, { ...habits, then });
    setBusy(false);
    setPicked(new Set());
    again();
    if (done) scans.find((scan) => scan.key === then)?.run();
  };

  const move = async (): Promise<void> => {
    const folder = await dialogs.pickFolder(t("Where do downloads land?"));
    if (folder === null) return;
    try {
      await app.settingSet(INBOX, folder);
      again();
    } catch (error: unknown) {
      onReport({ tone: "critical", title: t("The folder was not changed"), detail: describe(error) });
    }
  };

  return (
    <div>
      <PageHead title={t("New downloads")} detail={found?.folder && <span className="yk-mono">{found.folder}</span>}>
        <Button leadingVisual={GearIcon} onClick={() => void move()}>
          {t("Another folder…")}
        </Button>
      </PageHead>

      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      {!found && !problem && <Spinner aria-label={t("Reading the downloads")} />}
      {found && !found.there && (
        <InlineMessage variant="warning">{t("That folder is not there now. Choose another, or plug its drive in.")}</InlineMessage>
      )}

      {found?.there && (
        <>
          <div className="yk-files-bar">
            <FormControl>
              <Checkbox checked={everything} onChange={(event) => setEverything(event.target.checked)} />
              <FormControl.Label>{t("Show everything")}</FormControl.Label>
              <FormControl.Caption>
                {t("Otherwise only the kinds of file this library is made of, and only what it does not have.")}
              </FormControl.Caption>
            </FormControl>
          </div>
          {shown.length === 0 && kinds && (
            <div className="yk-empty">
              <Blankslate>
                <Blankslate.Heading>{t("Nothing new")}</Blankslate.Heading>
                <Blankslate.Description>
                  {t("What you download next is listed here when you come back to this window.")}
                </Blankslate.Description>
              </Blankslate>
            </div>
          )}
          {shown.length > 0 && (
            <ul className="yk-inbox" aria-label={t("New downloads")}>
              {shown.map((item) => (
                <Row
                  key={stamp(item)}
                  item={item}
                  held={held.get(stamp(item))}
                  picked={picked.has(stamp(item))}
                  onToggle={() => toggle(item)}
                />
              ))}
            </ul>
          )}
          {shown.length < fitting.length && (
            <Button onClick={() => setAll(true)}>{t("Show all {n}", { n: fitting.length })}</Button>
          )}
        </>
      )}

      {chosen.length > 0 && (
        <div className="yk-inbox-bar" role="group" aria-label={t("Bring them in")}>
          <Button
            leadingVisual={FileDirectoryIcon}
            aria-label={t("Into {folder}", { folder: habits.into === "" ? t("the library root") : habits.into })}
            onClick={() =>
              void ask.folder({ title: t("Bring them into…"), action: t("Into this folder") }).then((into) => {
                if (into !== undefined) choose({ into });
              })
            }
          >
            {t("Into {folder}", { folder: habits.into === "" ? t("the library root") : habits.into })}
          </Button>
          <Select
            aria-label={t("The originals")}
            value={habits.copy ? "copy" : "move"}
            onChange={(event) => choose({ copy: event.target.value === "copy" })}
          >
            <Select.Option value="move">{t("Move them")}</Select.Option>
            <Select.Option value="copy">{t("Copy them, leaving the originals")}</Select.Option>
          </Select>
          {packed && (
            <Select
              aria-label={t("Archives")}
              value={habits.archives}
              onChange={(event) => choose({ archives: event.target.value as Habits["archives"] })}
            >
              <Select.Option value="keep">{t("Keep archives packed")}</Select.Option>
              <Select.Option value="unpack">{t("Unpack, keeping the archive")}</Select.Option>
              <Select.Option value="swap">{t("Unpack, recycling the archive")}</Select.Option>
            </Select>
          )}
          <Select aria-label={t("Afterwards")} value={then} onChange={(event) => choose({ then: event.target.value })}>
            {scans.map((scan) => (
              <Select.Option key={scan.key} value={scan.key}>
                {t("Then: {what}", { what: scan.label })}
              </Select.Option>
            ))}
            <Select.Option value="entry">{t("Then: make an entry of each")}</Select.Option>
            <Select.Option value="">{t("Then: nothing more")}</Select.Option>
          </Select>
          <span className="yk-inbox-go">
            {size > 0 && <Text size="small">{sizeInWords(size)}</Text>}
            <Button variant="primary" loading={busy} onClick={() => void bring()}>
              {tn(chosen.length, "Bring in 1 item", "Bring in {n} items")}
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}

function Row({
  item,
  held,
  picked,
  onToggle,
}: {
  readonly item: Download;
  /** Where in the library it already is. */
  readonly held: string | undefined;
  readonly picked: boolean;
  readonly onToggle: () => void;
}): React.JSX.Element {
  const when = item.at === null ? undefined : `${dayOf(item.at)} ${timeOf(item.at)}`;
  return (
    <li>
      <label className="yk-inbox-row" data-picked={picked ? "true" : undefined}>
        <input type="checkbox" checked={picked} onChange={onToggle} aria-label={item.name} />
        <span className={item.kind === "folder" ? "yk-file-icon yk-file-folder" : "yk-file-icon"}>
          {item.kind === "folder" ? <FileDirectoryFillIcon /> : <FileIcon />}
        </span>
        <span className="yk-inbox-name">
          {item.name}
          <span className="yk-muted">
            {[when, item.size === null ? undefined : sizeInWords(item.size)].filter(Boolean).join(" · ")}
          </span>
        </span>
        {held && (
          <Label variant="accent" title={held}>
            {t("Already here")}
          </Label>
        )}
      </label>
    </li>
  );
}
