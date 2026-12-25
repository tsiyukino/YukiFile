/**
 * Giving many files new places or new names at once, seen before it is done.
 *
 * A person writes `{category}/{vendor}/{title}` and sees where every file
 * would go; the core then makes exactly those moves, all or none
 * (`file.arrange`), as one thing that Ctrl Z takes back. The working out is in
 * `arrange.ts`.
 */

import {
  Button,
  Checkbox,
  Dialog,
  FormControl,
  SegmentedControl,
  Spinner,
  Stack,
  Text,
  TextInput,
} from "@primer/react";
import { InlineMessage } from "@primer/react/experimental";
import { useEffect, useMemo, useRef, useState } from "react";

import { t, tn, word } from "../i18n/index.js";
import type { Api, AppApi, ObjectId } from "../plugin-host/commands.js";
import { arrange, COUNTER, FILE, rename, searchFor, split, unknownIn, type Disk, type Plan, type Stays, type Thing } from "./pattern.js";
import type { Report } from "./command.js";
import { describe } from "./problem.js";

export type ArrangeMode = "arrange" | "rename";

/** What is to be moved: objects with everywhere they sit, or paths. */
export type Among =
  | { readonly objects: ReadonlySet<ObjectId> | "all" }
  | { readonly paths: readonly string[] };

export interface ArrangeProps {
  readonly api: Api;
  readonly app: AppApi;
  /** Rename where they are, or put into folders. */
  readonly mode: ArrangeMode;
  readonly among: Among;
  /** Fields and vocabularies the plugins offer, which a pattern can use. */
  readonly detail: { readonly fields: readonly string[]; readonly vocabularies: readonly string[] };
  readonly onClose: () => void;
  readonly onDone: (report: Report) => void;
}

/** The setting that remembers the last pattern. */
export const PATTERN = "arrange.pattern";

/** How many rows of the preview are drawn. The rest are counted. */
const SHOWN = 200;

/** How many objects are read at a time. */
const PAGE = 400;

interface Gathered {
  readonly things: readonly Thing[];
  readonly disk: Disk;
}

/** What the files are, and what is known about each. */
export async function gather(api: Api, among: Among, detail: ArrangeProps["detail"]): Promise<Gathered> {
  const [known, walked] = await Promise.all([api.pathList(), api.fsWalk(null)]);
  const kinds = new Map(walked.map((entry) => [entry.path, entry.kind]));
  const owner = new Map(known.map((entry) => [entry.path, entry.object]));
  const chosen =
    "paths" in among
      ? among.paths
      : known.filter(({ object }) => among.objects === "all" || among.objects.has(object)).map(({ path }) => path);

  const objects = [...new Set(chosen.flatMap((path) => owner.get(path) ?? []))];
  const facts = new Map<ObjectId, Record<string, string>>();
  for (let at = 0; at < objects.length; at += PAGE) {
    const rows = await api.objectSummaries(objects.slice(at, at + PAGE), ["title", ...detail.fields], detail.vocabularies);
    for (const row of rows) {
      const held: Record<string, string> = { ...row.facets };
      for (const vocab of detail.vocabularies) {
        const labels = (row.terms ?? []).filter((term) => term.vocab === vocab).map((term) => term.label);
        if (labels.length === 1 && labels[0]) held[vocab] = labels[0];
        else if (labels.length > 1) held[vocab] = t("Several");
      }
      facts.set(row.id, held);
    }
  }

  const things = chosen.flatMap((path): Thing[] => {
    const kind = kinds.get(path);
    // Recorded and not on the disk: there is nothing to move.
    if (kind === undefined) return [];
    const own = facts.get(owner.get(path) ?? "") ?? {};
    // What has no title goes by its file's name, here as everywhere.
    return [{ path, kind, facts: { ...own, title: own["title"] || split(path, kind).stem } }];
  });
  return { things, disk: { paths: walked.map((entry) => entry.path), recorded: known.map((entry) => entry.path) } };
}

/** A pattern with its tokens in the person's language, and back. */
export function spoken(pattern: string, tokens: readonly string[]): string {
  return pattern.replace(/\{([^{}:]*)/g, (whole, name: string) => (tokens.includes(name) ? `{${nameOf(name)}` : whole));
}
export function meant(pattern: string, tokens: readonly string[]): string {
  const named = new Map(tokens.map((token) => [nameOf(token).toLowerCase(), token]));
  return pattern.replace(/\{([^{}:]*)/g, (whole, name: string) => {
    const token = named.get(name.trim().toLowerCase());
    return token === undefined ? whole : `{${token}`;
  });
}

function nameOf(token: string): string {
  if (token === COUNTER) return t("number");
  if (token === FILE) return t("file name");
  return word(token);
}

export function ArrangeDialog({ api, app, mode, among, detail, onClose, onDone }: ArrangeProps): React.JSX.Element {
  const [gathered, setGathered] = useState<Gathered | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [working, setWorking] = useState(false);

  const tokens = useMemo(
    () => [...new Set(["title", ...detail.fields, ...detail.vocabularies]), FILE, COUNTER],
    [detail.fields, detail.vocabularies],
  );
  const usual = mode === "rename" ? `{${FILE}}` : [...detail.fields.map((field) => `{${field}}`), "{title}"].join("/");
  const [typed, setTyped] = useState(spoken(usual, tokens));
  const [by, setBy] = useState<"pattern" | "replacing">(mode === "rename" ? "replacing" : "pattern");
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [regex, setRegex] = useState(false);
  const [skipMissing, setSkipMissing] = useState(false);
  const [prune, setPrune] = useState(true);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    gather(api, among, detail)
      .then((next) => {
        if (live) setGathered(next);
      })
      .catch((error: unknown) => {
        if (live) setProblem(describe(error));
      });
    if (mode === "arrange") {
      api
        .settingGet(PATTERN)
        .then((stored) => {
          if (live && stored) setTyped(spoken(stored, tokens));
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
    // Once: the dialog is opened anew for another set of files.
  }, []);

  const pattern = meant(typed, tokens);
  const unknown = unknownIn(pattern, tokens);
  const search = by === "replacing" && find !== "" ? searchFor(find, regex) : undefined;
  const plan: Plan | undefined = useMemo(() => {
    if (!gathered || (by === "pattern" && (unknown.length > 0 || pattern.trim() === ""))) return undefined;
    const { things, disk } = gathered;
    if (mode === "arrange") return arrange(things, pattern, disk, { skipMissing });
    return rename(things, by === "pattern" ? { by, pattern, from: 1 } : { by, find, replace, regex }, disk);
  }, [gathered, mode, by, pattern, unknown.length, find, replace, regex, skipMissing]);

  const insert = (token: string): void => {
    const box = input.current;
    const words = `{${nameOf(token)}}`;
    const [from, to] = [box?.selectionStart ?? typed.length, box?.selectionEnd ?? typed.length];
    setTyped(typed.slice(0, from) + words + typed.slice(to));
    // After the box holds the new text, or the caret goes to its end.
    requestAnimationFrame(() => {
      box?.focus();
      box?.setSelectionRange(from + words.length, from + words.length);
    });
  };

  const run = (): void => {
    if (!plan) return;
    setWorking(true);
    setProblem(undefined);
    if (mode === "arrange") app.settingSet(PATTERN, pattern).catch(() => undefined);
    app
      .fileArrange(plan.moves, mode === "arrange" && prune)
      .then(({ moved, cleared }) =>
        onDone({
          tone: "success",
          title:
            mode === "rename" ? tn(moved, "Renamed 1 item", "Renamed {n} items") : tn(moved, "Moved 1 item into place", "Moved {n} items into place"),
          detail: cleared > 0 ? tn(cleared, "1 empty folder cleared away", "{n} empty folders cleared away") : undefined,
          undo: "file.arrange",
        }),
      )
      .catch((error: unknown) => {
        setProblem(describe(error));
        setWorking(false);
      });
  };

  const moving = plan?.moves.length ?? 0;
  const count = gathered?.things.length ?? 0;
  return (
    <Dialog
      title={mode === "rename" ? t("Rename several") : t("Arrange files by a pattern")}
      subtitle={
        mode === "rename"
          ? t("New names for {n} items, where they are. What the library knows about them is kept.", { n: count })
          : t("What the library knows about a thing says which folder it goes in. Nothing is overwritten, and one undo puts it all back.")
      }
      width="xlarge"
      onClose={onClose}
      initialFocusRef={input}
      footerButtons={[
        { buttonType: "default", content: t("Cancel"), onClick: onClose },
        {
          buttonType: "primary",
          content:
            mode === "rename" ? tn(moving, "Rename 1 item", "Rename {n} items") : tn(moving, "Move 1 item", "Move {n} items"),
          onClick: run,
          disabled: working || moving === 0,
        },
      ]}
    >
      <Stack gap="normal">
        {mode === "rename" && (
          <SegmentedControl aria-label={t("How to rename")} onChange={(n) => setBy(n === 0 ? "replacing" : "pattern")}>
            <SegmentedControl.Button selected={by === "replacing"}>{t("Find and replace")}</SegmentedControl.Button>
            <SegmentedControl.Button selected={by === "pattern"}>{t("By a pattern")}</SegmentedControl.Button>
          </SegmentedControl>
        )}

        {by === "pattern" ? (
          <Stack gap="condensed">
            <FormControl>
              <FormControl.Label>{t("Pattern")}</FormControl.Label>
              <TextInput block ref={input} value={typed} className="yk-pattern" onChange={(event) => setTyped(event.target.value)} />
              <FormControl.Caption>
                {mode === "rename"
                  ? t("The extension is kept. {example} counts 001, 002, 003.", { example: `{${nameOf(COUNTER)}:3}` })
                  : t("A slash starts a folder. End with one to keep each file's own name.")}
              </FormControl.Caption>
            </FormControl>
            <div className="yk-tokens" role="group" aria-label={t("Put into the pattern")}>
              {tokens.map((token) => (
                <Button key={token} size="small" onClick={() => insert(token)}>
                  {nameOf(token)}
                </Button>
              ))}
            </div>
            {unknown.length > 0 && (
              <InlineMessage variant="warning">{t("Nothing here is called {what}", { what: unknown.map((one) => `{${one}}`).join(t(", ")) })}</InlineMessage>
            )}
          </Stack>
        ) : (
          <Stack direction="horizontal" gap="normal" wrap="wrap" align="end">
            <FormControl>
              <FormControl.Label>{t("Find")}</FormControl.Label>
              <TextInput ref={input} value={find} onChange={(event) => setFind(event.target.value)} />
            </FormControl>
            <FormControl>
              <FormControl.Label>{t("Replace with")}</FormControl.Label>
              <TextInput value={replace} onChange={(event) => setReplace(event.target.value)} />
            </FormControl>
            <FormControl>
              <Checkbox checked={regex} onChange={(event) => setRegex(event.target.checked)} />
              <FormControl.Label>{t("Regular expression")}</FormControl.Label>
            </FormControl>
          </Stack>
        )}
        {typeof search === "string" && <InlineMessage variant="warning">{search}</InlineMessage>}

        {mode === "arrange" && (
          <Stack direction="horizontal" gap="normal" wrap="wrap">
            <FormControl>
              <Checkbox checked={skipMissing} onChange={(event) => setSkipMissing(event.target.checked)} />
              <FormControl.Label>{t("Skip a folder level when nothing is known for it")}</FormControl.Label>
            </FormControl>
            <FormControl>
              <Checkbox checked={prune} onChange={(event) => setPrune(event.target.checked)} />
              <FormControl.Label>{t("Clear away folders left empty")}</FormControl.Label>
            </FormControl>
          </Stack>
        )}

        {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
        {!gathered && !problem && <Spinner aria-label={t("Reading the disk")} />}
        {plan && <Preview plan={plan} mode={mode} />}
      </Stack>
    </Dialog>
  );
}

/** Where everything goes, and what does not and why. */
function Preview({ plan, mode }: { readonly plan: Plan; readonly mode: "arrange" | "rename" }): React.JSX.Element {
  const { moves, settled, stays } = plan;
  return (
    <Stack gap="condensed">
      <Text size="small" aria-live="polite">
        {[
          tn(moves.length, "1 changes", "{n} change"),
          ...(settled > 0 ? [mode === "rename" ? t("{n} keep their name", { n: settled }) : t("{n} already in place", { n: settled })] : []),
          ...staying(stays),
        ].join(t(", "))}
      </Text>
      {moves.length > 0 && (
        <div className="yk-moves" tabIndex={0} role="region" aria-label={t("What will change")}>
          <table className="yk-table">
            <thead>
              <tr>
                <th>{t("Now")}</th>
                <th>{t("Then")}</th>
              </tr>
            </thead>
            <tbody>
              {moves.slice(0, SHOWN).map(({ from, to }) => (
                <tr key={from}>
                  <td>
                    <PathText path={from} short={mode === "rename"} />
                  </td>
                  <td>
                    <PathText path={to} short={mode === "rename"} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {moves.length > SHOWN && <Text size="small" className="yk-muted">{t("and {n} more", { n: moves.length - SHOWN })}</Text>}
    </Stack>
  );
}

/** What stays where it is, counted by reason. */
function staying(stays: readonly Stays[]): string[] {
  const counts = new Map<string, number>();
  for (const stay of stays) {
    const why = stay.why === "missing" ? `missing ${stay.what}` : stay.why;
    counts.set(why, (counts.get(why) ?? 0) + 1);
  }
  return [...counts].map(([why, n]) => {
    if (why === "holds") return t("{n} folders stay, holding other things", { n });
    if (why === "nameless") return t("{n} stay, left without a name", { n });
    return t("{n} stay, with no {what}", { n, what: nameOf(why.slice("missing ".length)) });
  });
}

/** A path with its last name standing out. */
function PathText({ path, short }: { readonly path: string; readonly short: boolean }): React.JSX.Element {
  const at = path.lastIndexOf("/") + 1;
  return (
    <span className="yk-path" title={path}>
      {!short && at > 0 && <span className="yk-muted">{path.slice(0, at)}</span>}
      {path.slice(at)}
    </span>
  );
}
