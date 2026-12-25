/**
 * What the library holds, as rows with columns.
 *
 * For comparing rather than recognising: every price in a line, every shop in
 * a line. The columns are what the plugins filter by, the vocabularies they
 * bring and the fields they said were worth one, so a library of papers and
 * one of avatars each get their own table out of the same component.
 */

import { HeartFillIcon, StackIcon } from "@primer/octicons-react";

import { label, t, word } from "../i18n/index.js";
import type { Api, ObjectId, Summary } from "../plugin-host/commands.js";
import { ICONS, termsLine, useCoverUrl } from "./Card.js";
import { menuAt, type Point } from "./command.js";
import { isFavourite } from "./favourite.js";
import { placeholderFor, titleOf } from "./grid.js";
import { keyOf } from "./look.js";
import type { Detail } from "./useObjects.js";

export interface ListViewProps {
  readonly api: Api;
  readonly rows: readonly Summary[];
  readonly detail: Detail;
  readonly label: string;
  readonly current?: ObjectId | undefined;
  readonly selected?: ReadonlySet<ObjectId> | undefined;
  readonly onToggle?: ((summary: Summary, index: number, event: React.MouseEvent) => void) | undefined;
  readonly onChoose: (summary: Summary) => void;
  readonly onOpen?: ((summary: Summary) => void) | undefined;
  readonly onMenu?: ((summary: Summary, at: Point) => void) | undefined;
}

export function ListView(props: ListViewProps): React.JSX.Element {
  const { api, rows, detail, current, selected, onToggle, onChoose, onOpen, onMenu } = props;
  const selecting = (selected?.size ?? 0) > 0;
  return (
    <div className="yk-table-scroll">
      <table className="yk-table" aria-label={props.label}>
        <thead>
          <tr>
            {onToggle && <th className="yk-table-check" aria-label={t("Selected")} />}
            <th>{t("Name")}</th>
            {detail.fields.map((field) => (
              <th key={field}>{label(field)}</th>
            ))}
            {detail.vocabularies.map((vocab) => (
              <th key={vocab}>{label(vocab)}</th>
            ))}
            <th>{t("Location")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.id}
              data-current={row.id === current ? "true" : undefined}
              data-selected={selected?.has(row.id) ? "true" : undefined}
              data-look={keyOf({ of: "object", id: row.id })}
              onContextMenu={menuAt(onMenu && ((at) => onMenu(row, at)))}
              onClick={(event) => {
                if (onToggle && (selecting || event.ctrlKey || event.metaKey || event.shiftKey)) onToggle(row, index, event);
                else onChoose(row);
              }}
            >
              {onToggle && (
                <td className="yk-table-check">
                  <input
                    type="checkbox"
                    checked={selected?.has(row.id) ?? false}
                    aria-label={t("Select {name}", { name: titleOf(row) })}
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggle(row, index, event);
                    }}
                    onChange={() => undefined}
                  />
                </td>
              )}
              <td>
                <div className="yk-table-name">
                  <Thumb api={api} summary={row} />
                  {/* The row is the target for a pointer; this is the one for
                      a keyboard and a screen reader. */}
                  <button type="button" className="yk-table-title" data-look-by="">
                    {titleOf(row)}
                  </button>
                  {isFavourite(row) && <HeartFillIcon size={12} className="yk-heart" aria-label={t("Favourite")} />}
                  {onOpen && (row.children ?? 0) > 0 && (
                    <button
                      type="button"
                      className="yk-table-open"
                      aria-label={t("Open {name}", { name: titleOf(row) })}
                      title={t("{n} inside", { n: row.children ?? 0 })}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(row);
                      }}
                    >
                      <StackIcon size={12} />
                      {row.children}
                    </button>
                  )}
                </div>
              </td>
              {detail.fields.map((field) => (
                <td key={field}>{word(row.facets?.[field] ?? "")}</td>
              ))}
              {detail.vocabularies.map((vocab) => (
                <td key={vocab}>
                  {termsLine((row.terms ?? []).filter((term) => term.vocab === vocab).map((term) => term.label))}
                </td>
              ))}
              <td className="yk-table-path" title={row.path ?? undefined}>
                {row.path}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Thumb({ api, summary }: { readonly api: Api; readonly summary: Summary }): React.JSX.Element {
  const url = useCoverUrl(api, summary.cover ?? summary.previews?.[0]);
  const placeholder = placeholderFor(summary);
  const Icon = ICONS[placeholder];
  return (
    <span className="yk-cover yk-thumb" data-kind={url ? undefined : placeholder}>
      {url ? <img src={url} alt="" loading="lazy" decoding="async" /> : <Icon size={16} />}
    </span>
  );
}
