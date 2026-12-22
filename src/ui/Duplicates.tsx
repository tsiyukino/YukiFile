/**
 * Finding files that are the same, and letting go of the spare copies.
 *
 * The core compares contents, so two names for one download are found and
 * two different files of one size are not. One copy of each always stays: the
 * last one left in a group cannot be chosen, so no run of clicks here loses
 * the only copy of anything.
 */

import { Button, FormControl, Label, Select, Spinner, Stack, Text } from "@primer/react";
import { InlineMessage } from "@primer/react/experimental";
import { FileIcon, SearchIcon, TrashIcon } from "@primer/octicons-react";
import { useState } from "react";

import { t, tn } from "../i18n/index.js";
import type { AppApi, DuplicateGroup, Duplicates as Found } from "../plugin-host/commands.js";
import { recycleFiles, revealFile, type FileWork } from "./fileWork.js";
import { describe } from "./problem.js";
import { sizeInWords } from "./words.js";

const MB = 1024 * 1024;

/** The smallest file worth comparing. Small ones are many and free little. */
const SMALLEST: readonly { readonly bytes: number; readonly says: () => string }[] = [
  { bytes: 10 * MB, says: () => t("Over {size}", { size: "10 MB" }) },
  { bytes: MB, says: () => t("Over {size}", { size: "1 MB" }) },
  { bytes: 1, says: () => t("Any size") },
];

/** Every copy but the first of each group. */
export function sparesIn(groups: readonly DuplicateGroup[]): string[] {
  return groups.flatMap((group) => group.paths.slice(1));
}

export function Duplicates({ app, work }: { readonly app: AppApi; readonly work: FileWork }): React.JSX.Element {
  const [smallest, setSmallest] = useState(MB);
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<Found | undefined>(undefined);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | undefined>(undefined);

  const look = (): void => {
    setLooking(true);
    setProblem(undefined);
    app
      .fileDuplicates(smallest)
      .then((next) => {
        setFound(next);
        setChosen(new Set());
      })
      .catch((error: unknown) => setProblem(describe(error)))
      .finally(() => setLooking(false));
  };

  const toggle = (path: string): void =>
    setChosen((held) => {
      const next = new Set(held);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const recycle = (): void =>
    void recycleFiles(work, [...chosen]).then((gone) => {
      if (gone) look();
    });

  return (
    <Stack gap="condensed">
      <Text size="small" className="yk-muted">
        {t("Compares what is in the files, not what they are called. A large library takes a while to read.")}
      </Text>
      <Stack direction="horizontal" gap="condensed" align="end" wrap="wrap">
        <FormControl disabled={looking}>
          <FormControl.Label>{t("Compare files")}</FormControl.Label>
          <Select value={String(smallest)} onChange={(event) => setSmallest(Number(event.target.value))}>
            {SMALLEST.map((option) => (
              <Select.Option key={option.bytes} value={String(option.bytes)}>
                {option.says()}
              </Select.Option>
            ))}
          </Select>
        </FormControl>
        <Button leadingVisual={SearchIcon} disabled={looking} onClick={look}>
          {looking ? t("Reading files…") : t("Find duplicates")}
        </Button>
        {looking && <Spinner size="small" aria-label={t("Reading files…")} />}
        {found && found.groups.length > 0 && (
          <>
            <Button onClick={() => setChosen(new Set(sparesIn(found.groups)))}>{t("Choose the spare copies")}</Button>
            <Button variant="danger" leadingVisual={TrashIcon} disabled={chosen.size === 0} onClick={recycle}>
              {tn(chosen.size, "Recycle 1 file…", "Recycle {n} files…")}
            </Button>
          </>
        )}
      </Stack>
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      {found && (
        <Text size="small">
          {found.groups.length === 0
            ? t("No two files are the same.")
            : t("{n} files have copies. Keeping one of each frees {size}.", {
                n: found.groups.length,
                size: sizeInWords(found.wasted),
              })}
          {found.unreadable.length > 0 && ` ${t("{n} could not be read.", { n: found.unreadable.length })}`}
        </Text>
      )}
      {found?.groups.map((group) => (
        <Group
          key={group.paths.join("\n")}
          group={group}
          chosen={chosen}
          onToggle={toggle}
          onReveal={(path) => void revealFile(work, path)}
        />
      ))}
    </Stack>
  );
}

function Group({
  group,
  chosen,
  onToggle,
  onReveal,
}: {
  readonly group: DuplicateGroup;
  readonly chosen: ReadonlySet<string>;
  readonly onToggle: (path: string) => void;
  readonly onReveal: (path: string) => void;
}): React.JSX.Element {
  const staying = group.paths.filter((path) => !chosen.has(path));
  return (
    <ul className="yk-duplicate">
      {group.paths.map((path) => {
        const last = staying.length === 1 && staying[0] === path;
        return (
          <li key={path} className="yk-duplicate-row">
            <input
              type="checkbox"
              checked={chosen.has(path)}
              disabled={last}
              aria-label={t("Recycle {name}", { name: path })}
              onChange={() => onToggle(path)}
            />
            <FileIcon />
            <button type="button" className="yk-link yk-mono" onClick={() => onReveal(path)}>
              {path}
            </button>
            {last ? <Label>{t("stays")}</Label> : <span className="yk-muted">{sizeInWords(group.size)}</span>}
          </li>
        );
      })}
    </ul>
  );
}
