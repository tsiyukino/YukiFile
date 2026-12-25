/**
 * Looking at something without going to it.
 *
 * The space bar on anything in the grid or the file list draws it large over
 * the window: a picture, a readme, what an archive holds, a model turning.
 * Arrow keys go on to the next, Enter opens the thing's own page, and the
 * space bar again puts it away. A person going through sixty downloads to see
 * what they are never leaves the list.
 *
 * What a file looks like is a plugin's to say, by extension
 * (`contributes.previews`). What a folder or a grouping looks like is what it
 * holds, which the window knows how to show by itself.
 */

import { Button, IconButton, Spinner } from "@primer/react";
import { ArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon, InfoIcon, LinkExternalIcon, XIcon } from "@primer/octicons-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { pluginName, t, tn } from "../i18n/index.js";
import type { Entry, ObjectId, Summary } from "../plugin-host/commands.js";
import type { Looked } from "../plugin-host/panel.js";
import { ICONS, Picture, urlFor } from "./Card.js";
import { placeholderFor, titleOf } from "./grid.js";
import { Guard } from "./Guard.js";
import { drawnBy, keyOf, nameOf, onScreen, previewFor, subjectOf, type Subject } from "./look.js";
import type { ObjectWork } from "./objectWork.js";
import { describe } from "./problem.js";
import { Tiles } from "./Tiles.js";
import { sizeInWords } from "./words.js";

/** One look, and what the arrow keys go through from it. */
export interface Step {
  readonly key: string;
  /** Absent on the first, where they go through what is on screen. */
  readonly among?: readonly string[] | undefined;
}

/** What a look is at, once read. */
interface Seen {
  readonly key: string;
  readonly name: string;
  /** Said beside the name: where it is. */
  readonly under: string;
  /** The object, when there is one to open. */
  readonly object?: ObjectId | undefined;
  readonly cover?: string | null | undefined;
  /** The file or folder on disk, or in an archive on disk. */
  readonly at?: Looked | undefined;
  readonly folder: boolean;
}

function seenFrom(key: string, subject: Exclude<Subject, { of: "object" }>): Seen {
  const at: Looked = subject.of === "member" ? { path: subject.path, member: subject.member } : { path: subject.path };
  return { key, name: nameOf(at), under: at.member === undefined ? at.path : `${at.path} › ${at.member}`, at, folder: subject.of === "folder" };
}

function useSeen(work: ObjectWork, key: string): { readonly seen: Seen | undefined; readonly problem: string | undefined } {
  const [read, setRead] = useState<Seen | { readonly key: string; readonly problem: string } | undefined>(undefined);
  const subject = subjectOf(key);
  const id = subject?.of === "object" ? subject.id : undefined;
  useEffect(() => {
    if (id === undefined) return;
    let live = true;
    work.api
      .objectSummaries([id])
      .then(([row]) => {
        if (!live || !row) return;
        setRead({
          key,
          name: titleOf(row),
          under: row.path ?? "",
          object: row.id,
          cover: row.cover,
          at: row.path === null ? undefined : { path: row.path },
          folder: row.kind === "folder",
        });
      })
      .catch((error: unknown) => {
        if (live) setRead({ key, problem: describe(error) });
      });
    return () => {
      live = false;
    };
  }, [work.api, key, id]);
  if (subject !== undefined && subject.of !== "object") return { seen: seenFrom(key, subject), problem: undefined };
  if (read?.key !== key) return { seen: undefined, problem: undefined };
  return "problem" in read ? { seen: undefined, problem: read.problem } : { seen: read, problem: undefined };
}

export interface QuickLookProps {
  readonly work: ObjectWork;
  /** Where the looking has got to: into an archive, and at one thing in it. */
  readonly steps: readonly Step[];
  /** With none, it is put away. */
  readonly onSteps: (steps: readonly Step[]) => void;
  readonly onOpen: (id: ObjectId) => void;
}

export function QuickLook({ work, steps, onSteps, onOpen }: QuickLookProps): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const step = steps[steps.length - 1];
  const key = step?.key ?? "";
  const { seen, problem } = useSeen(work, key);

  // Read off the page once it is drawn, and again when the next page of a
  // long grid may have come in.
  const [drawn, setDrawn] = useState<readonly string[]>([]);
  useLayoutEffect(() => setDrawn(onScreen().map((at) => at.dataset["look"] ?? "")), [key]);
  const among = step?.among ?? drawn;
  const here = among.indexOf(key);
  const close = (): void => {
    onSteps([]);
    // Back to the thing last looked at, so the next key press goes on from it.
    const last = steps[0]?.key;
    const at = onScreen().find((candidate) => candidate.dataset["look"] === last);
    (at?.querySelector<HTMLElement>("[data-look-by]") ?? at)?.focus();
  };
  const move = (by: number): void => {
    const next = among[here + by];
    if (here === -1 || next === undefined || step === undefined) return;
    onSteps([...steps.slice(0, -1), { ...step, key: next }]);
    if (steps.length === 1) onScreen().find((at) => at.dataset["look"] === next)?.scrollIntoView?.({ block: "nearest" });
  };
  const into = (next: Step): void => onSteps([...steps, next]);
  const back = (): void => onSteps(steps.slice(0, -1));
  const openFile = (): void => {
    if (!seen?.at) return;
    work.app
      .fileOpen(seen.at.path, seen.at.member)
      .catch((error: unknown) =>
        work.onReport({ tone: "critical", title: t("{name} could not be opened", { name: seen.name }), detail: describe(error) }),
      );
  };

  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keys.current = (event) => {
    const { target } = event;
    // What is being typed in or played has its own use for these keys.
    if (target instanceof Element && target.matches("input, textarea, select, video, audio")) {
      if (event.key !== "Escape") return;
    }
    const act: Record<string, () => void> = {
      " ": close,
      Escape: close,
      ArrowLeft: () => move(-1),
      ArrowUp: () => move(-1),
      ArrowRight: () => move(1),
      ArrowDown: () => move(1),
      Backspace: () => (steps.length > 1 ? back() : close()),
      Enter: () => (seen?.object !== undefined ? onOpen(seen.object) : openFile()),
    };
    // Enter on a button in here presses that button.
    if (event.key === "Enter" && target instanceof Element && target.matches("button, a")) return;
    const chosen = act[event.key];
    if (!chosen || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    chosen();
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => keys.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // What was pressed to get here may be gone from the page, and the focus with it.
  useEffect(() => box.current?.focus(), [key]);

  const name = seen?.name ?? "";
  return (
    <div className="yk-look-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div ref={box} className="yk-look" role="dialog" aria-modal="true" aria-label={t("Quick look at {name}", { name })} tabIndex={-1}>
        <header className="yk-look-head">
          {steps.length > 1 && <IconButton icon={ArrowLeftIcon} variant="invisible" aria-label={t("Back")} onClick={back} />}
          <div className="yk-look-name">
            <strong>{name}</strong>
            <span className="yk-muted">{seen?.under}</span>
          </div>
          {here !== -1 && among.length > 1 && (
            <span className="yk-look-count">
              <IconButton icon={ChevronLeftIcon} size="small" variant="invisible" aria-label={t("The one before")} disabled={here === 0} onClick={() => move(-1)} />
              {t("{n} of {total}", { n: here + 1, total: among.length })}
              <IconButton
                icon={ChevronRightIcon}
                size="small"
                variant="invisible"
                aria-label={t("The next one")}
                disabled={here === among.length - 1}
                onClick={() => move(1)}
              />
            </span>
          )}
          {seen?.object !== undefined && (
            <Button leadingVisual={InfoIcon} onClick={() => seen.object !== undefined && onOpen(seen.object)}>
              {t("Open its page")}
            </Button>
          )}
          {seen?.at && (
            <Button leadingVisual={LinkExternalIcon} onClick={openFile}>
              {seen.folder ? t("Open folder") : t("Open file")}
            </Button>
          )}
          <IconButton icon={XIcon} variant="invisible" aria-label={t("Close")} onClick={close} />
        </header>
        <div className="yk-look-body" key={key}>
          {problem && <p className="yk-look-note">{problem}</p>}
          {!seen && !problem && <Spinner aria-label={t("Loading…")} />}
          {seen && <Body work={work} seen={seen} onInto={into} />}
        </div>
      </div>
    </div>
  );
}

function Body({ work, seen, onInto }: { readonly work: ObjectWork; readonly seen: Seen; readonly onInto: (step: Step) => void }): React.JSX.Element {
  const { at } = seen;
  if (at === undefined || seen.folder) return <Holds work={work} seen={seen} onInto={onInto} />;

  const offered = previewFor(work.plugins, seen.name);
  const Drawn = offered && drawnBy(offered, work.loaded);
  if (!offered || !Drawn) return <Plain work={work} seen={seen} />;
  return (
    <Guard name={pluginName(offered.plugin)}>
      <Drawn
        api={work.api}
        at={at}
        name={seen.name}
        url={() => (at.member === undefined ? urlFor(work.api, at.path) : work.api.archiveMemberUrl(at.path, at.member))}
        looks={(name) => at.member === undefined && previewFor(work.plugins, name) !== undefined && !work.archives.includes(name.split(".").pop() ?? "")}
        onLook={(member, among) =>
          onInto({
            key: keyOf({ of: "member", path: at.path, member }),
            among: among?.map((one) => keyOf({ of: "member", path: at.path, member: one })),
          })
        }
      />
    </Guard>
  );
}

/** A file nothing here can draw: its cover if it has one, or what it is. */
function Plain({ work, seen }: { readonly work: ObjectWork; readonly seen: Seen }): React.JSX.Element {
  const Icon = ICONS[placeholderFor({ path: seen.at?.path ?? null, kind: seen.folder ? "folder" : "file" })];
  return (
    <div className="yk-look-plain">
      <Picture api={work.api} path={seen.cover}>
        <Icon size={64} />
        <p className="yk-muted">{t("There is no preview for this kind of file.")}</p>
      </Picture>
    </div>
  );
}

/** The most things a folder shows at a glance. */
const SHOWN = 300;

/** What a folder or a grouping holds. */
function Holds({ work, seen, onInto }: { readonly work: ObjectWork; readonly seen: Seen; readonly onInto: (step: Step) => void }): React.JSX.Element {
  const [inside, setInside] = useState<{ readonly entries: readonly Entry[] } | { readonly rows: readonly Summary[] } | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const path = seen.at?.path;
  const { api } = work;
  useEffect(() => {
    let live = true;
    const read =
      path === undefined
        ? api
            .objectQuery({ within: seen.object ?? null }, "name", 0, SHOWN)
            .then((page) => (page.ids.length > 0 ? api.objectSummaries(page.ids) : []))
            .then((rows) => ({ rows }))
        : api.fsWalk(path, 1).then((entries) => ({ entries }));
    read
      .then((next) => {
        if (live) setInside(next);
      })
      .catch((error: unknown) => {
        if (live) setProblem(describe(error));
      });
    return () => {
      live = false;
    };
  }, [api, path, seen.object]);

  if (problem) return <p className="yk-look-note">{problem}</p>;
  if (!inside) return <Spinner aria-label={t("Loading…")} />;

  const tiles =
    "rows" in inside
      ? inside.rows.map((row) => {
          const cover = row.cover ?? row.previews?.[0];
          return {
            key: keyOf({ of: "object", id: row.id }),
            name: titleOf(row),
            detail: undefined,
            kind: placeholderFor(row),
            picture: cover ? () => urlFor(api, cover) : undefined,
          };
        })
      : [...inside.entries]
          .sort((a, b) => Number(b.kind === "folder") - Number(a.kind === "folder") || a.path.localeCompare(b.path, undefined, { numeric: true }))
          .slice(0, SHOWN)
          .map((entry) => {
            const full = `${path ?? ""}/${entry.path}`;
            const kind = placeholderFor(entry);
            return {
              key: keyOf({ of: entry.kind, path: full }),
              name: entry.path,
              detail: entry.size === null ? undefined : sizeInWords(entry.size),
              kind,
              picture: kind === "image" ? () => urlFor(api, full) : undefined,
            };
          });
  const among = tiles.map((tile) => tile.key);
  const total = "rows" in inside ? inside.rows.length : inside.entries.length;
  return (
    <div className="yk-look-holds">
      {seen.cover && (
        <div className="yk-look-cover">
          <Picture api={api} path={seen.cover} />
        </div>
      )}
      <div className="yk-look-inside">
        <p className="yk-muted">
          {total === 0 ? t("There is nothing in it.") : tn(total, "1 item", "{n} items")}
          {total > tiles.length && t(", the first {n} shown", { n: tiles.length })}
        </p>
        <Tiles label={seen.name} tiles={tiles.map((tile) => ({ ...tile, onOpen: () => onInto({ key: tile.key, among }) }))} />
      </div>
    </div>
  );
}
