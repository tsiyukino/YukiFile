/**
 * The command palette: everything by typing its name.
 *
 * One box over the window that finds a page, something to do, an object, or
 * a name from a vocabulary, and goes there on Enter. The arrow keys move a
 * mark through the list while the caret stays in the box, which is what a
 * combobox is for: typing more is always possible.
 */

import { FilterIcon, FileIcon, SearchIcon, TagIcon, type Icon } from "@primer/octicons-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { label, t } from "../i18n/index.js";
import type { Api, ObjectId } from "../plugin-host/commands.js";
import type { Command } from "./command.js";
import { titleOf } from "./grid.js";
import { useFoundObjects, useFoundTerms } from "./search.js";
import type { TermRef } from "./Terms.js";

const OBJECTS = 8;
const TERMS = 6;

interface Row {
  readonly key: string;
  readonly section: string;
  readonly icon: Icon;
  readonly label: string;
  readonly detail: string | undefined;
  readonly run: () => void;
}

export interface PaletteProps {
  readonly api: Api;
  /** Pages and actions, in the order worth offering. */
  readonly commands: readonly Command[];
  readonly onObject: (id: ObjectId) => void;
  readonly onTerm: (term: TermRef) => void;
  /** Search the whole library for what was typed. */
  readonly onSearch: (text: string) => void;
  readonly onClose: () => void;
}

/** The commands whose name or description holds every word typed. */
export function commandsMatching(commands: readonly Command[], typed: string): Command[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((command) => {
    const said = `${command.label} ${command.detail ?? ""}`.toLowerCase();
    return !command.disabled && words.every((word) => said.includes(word));
  });
}

export function Palette({ api, commands, onObject, onTerm, onSearch, onClose }: PaletteProps): React.JSX.Element {
  const [typed, setTyped] = useState("");
  const [marked, setMarked] = useState(0);
  const objects = useFoundObjects(api, typed, OBJECTS);
  const terms = useFoundTerms(api, typed, TERMS);
  const list = useRef<HTMLDivElement>(null);

  const rows = useMemo<Row[]>(
    () => [
      ...objects.map((row) => ({
        key: `object:${row.id}`,
        section: t("Objects"),
        icon: FileIcon,
        label: titleOf(row),
        detail: row.path ?? undefined,
        run: () => onObject(row.id),
      })),
      ...terms.map((term) => ({
        key: `term:${term.vocab}:${term.id}`,
        section: t("Names"),
        icon: TagIcon,
        label: term.label,
        detail: label(term.vocab),
        run: () => onTerm({ vocab: term.vocab, id: term.id }),
      })),
      ...commandsMatching(commands, typed).map((command) => ({
        key: `command:${command.key}`,
        section: t("Go to and do"),
        icon: command.icon,
        label: command.label,
        detail: command.detail,
        run: command.run,
      })),
      ...(typed.trim() === ""
        ? []
        : [
            {
              key: "search",
              section: t("Library"),
              icon: FilterIcon,
              label: t("Show everything matching “{text}”", { text: typed.trim() }),
              detail: undefined,
              run: () => onSearch(typed.trim()),
            },
          ]),
    ],
    [objects, terms, commands, typed, onObject, onTerm, onSearch],
  );
  const at = Math.min(marked, rows.length - 1);

  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "nearest" });
  }, [at]);

  const choose = (row: Row | undefined): void => {
    if (!row) return;
    onClose();
    row.run();
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") setMarked(rows.length === 0 ? 0 : (at + 1) % rows.length);
    else if (event.key === "ArrowUp") setMarked(rows.length === 0 ? 0 : (at - 1 + rows.length) % rows.length);
    else if (event.key === "Enter") choose(rows[at]);
    else if (event.key === "Escape") onClose();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      className="yk-palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="yk-palette" role="dialog" aria-modal="true" aria-label={t("Find anything")}>
        <div className="yk-palette-box">
          <SearchIcon />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="yk-palette-list"
            aria-activedescendant={rows[at] ? `yk-palette-${at}` : undefined}
            aria-label={t("Find anything")}
            placeholder={t("An object, an avatar, a tag, something to do…")}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setMarked(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div className="yk-palette-list" id="yk-palette-list" role="listbox" aria-label={t("Found")} ref={list}>
          {rows.map((row, index) => (
            <div key={row.key}>
              {rows[index - 1]?.section !== row.section && <div className="yk-palette-section">{row.section}</div>}
              <div
                id={`yk-palette-${index}`}
                className="yk-palette-row"
                role="option"
                aria-selected={index === at}
                onMouseMove={() => setMarked(index)}
                onClick={() => choose(row)}
              >
                <row.icon />
                <span className="yk-palette-label">{row.label}</span>
                {row.detail && <span className="yk-palette-detail">{row.detail}</span>}
              </div>
            </div>
          ))}
          {rows.length === 0 && <p className="yk-muted yk-facet-note">{t("Nothing is called that.")}</p>}
        </div>
      </div>
    </div>
  );
}
