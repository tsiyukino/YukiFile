/**
 * Look, choose, deal with it: the shape every part of tidying up shares.
 *
 * Nothing is looked for until asked, since each search reads the disk. What
 * is found starts out chosen, for a person who came to clear it all, and what
 * is done is one deed they can take back.
 */

import { Button, Spinner, Stack, Text } from "@primer/react";
import { InlineMessage } from "@primer/react/experimental";
import { SearchIcon } from "@primer/octicons-react";
import { useState } from "react";

import { t } from "../i18n/index.js";
import { describe } from "./problem.js";

export interface Finding {
  readonly key: string;
  readonly title: string;
  readonly detail?: string | undefined;
  /** On the right: a size, a button. */
  readonly end?: React.ReactNode;
  /** What pressing its name does. */
  readonly onOpen?: (() => void) | undefined;
}

export interface FindingsProps<T extends Finding> {
  readonly look: () => Promise<readonly T[]>;
  /** What the button that looks says. */
  readonly find: string;
  /** What to say when there is nothing. */
  readonly none: string;
  /** What was found, in a line. */
  readonly found: (all: readonly T[]) => string;
  /** The button that deals with what is chosen. */
  readonly act: (chosen: readonly T[]) => string;
  /** Resolves true when it was done, and the list is read again. */
  readonly run: (chosen: readonly T[]) => Promise<boolean>;
  readonly danger?: boolean;
}

export function Findings<T extends Finding>({ look, find, none, found, act, run, danger = false }: FindingsProps<T>): React.JSX.Element {
  const [rows, setRows] = useState<readonly T[] | undefined>(undefined);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  const search = async (): Promise<void> => {
    setBusy(true);
    setProblem(undefined);
    try {
      setRows(await look());
      setLeft(new Set());
    } catch (error: unknown) {
      setProblem(describe(error));
    } finally {
      setBusy(false);
    }
  };
  const chosen = (rows ?? []).filter((row) => !left.has(row.key));
  const deal = async (): Promise<void> => {
    setBusy(true);
    const done = await run(chosen);
    setBusy(false);
    if (done) await search();
  };
  const toggle = (key: string): void =>
    setLeft((held) => {
      const next = new Set(held);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <Stack gap="condensed">
      <Stack direction="horizontal" gap="condensed" align="center" wrap="wrap">
        <Button leadingVisual={SearchIcon} disabled={busy} onClick={() => void search()}>
          {rows ? t("Look again") : find}
        </Button>
        {rows && rows.length > 0 && (
          <Button variant={danger ? "danger" : "default"} disabled={busy || chosen.length === 0} onClick={() => void deal()}>
            {act(chosen)}
          </Button>
        )}
        {busy && <Spinner size="small" aria-label={t("Looking…")} />}
      </Stack>
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      {rows && <Text size="small">{rows.length === 0 ? none : found(rows)}</Text>}
      {rows && rows.length > 0 && (
        <ul className="yk-findings">
          {rows.map((row) => (
            <li key={row.key} className="yk-finding">
              <input
                type="checkbox"
                checked={!left.has(row.key)}
                aria-label={t("Choose {name}", { name: row.title })}
                onChange={() => toggle(row.key)}
              />
              <div className="yk-finding-text">
                {row.onOpen ? (
                  <button type="button" className="yk-link" onClick={row.onOpen}>
                    {row.title}
                  </button>
                ) : (
                  <span>{row.title}</span>
                )}
                {row.detail && <span className="yk-muted">{row.detail}</span>}
              </div>
              {row.end}
            </li>
          ))}
        </ul>
      )}
    </Stack>
  );
}
