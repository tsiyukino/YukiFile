/**
 * One object as a cover with a name under it.
 *
 * Shared by the grid and the term page, so an object looks the same wherever
 * it turns up. A card is two buttons side by side rather than one inside the
 * other: choosing the object and opening what it contains are different
 * things, and a button nested in a button is invalid markup that a browser
 * is free to rearrange.
 */

import {
  CheckIcon,
  TagIcon,
  FileDirectoryIcon,
  FileIcon,
  FileMediaIcon,
  FileZipIcon,
  HeartFillIcon,
  HeartIcon,
  PackageIcon,
  StackIcon,
} from "@primer/octicons-react";
import { useEffect, useState } from "react";

import { t, word } from "../i18n/index.js";
import type { Api, ObjectId, Summary } from "../plugin-host/commands.js";
import "./grid.css";
import { menuAt, type Point } from "./command.js";
import { isFavourite } from "./favourite.js";
import { FAVOURITE } from "./filters.js";
import { keyOf } from "./look.js";
import { pathUnder, placeholderFor, titleOf, type Placeholder } from "./grid.js";

/** How large the cards are drawn. */
export type CardSize = "small" | "medium" | "large";

/** The icon a placeholder draws. */
export const ICONS: Record<Placeholder, React.ComponentType<{ size?: number }>> = {
  folder: FileDirectoryIcon,
  package: PackageIcon,
  archive: FileZipIcon,
  image: FileMediaIcon,
  document: FileIcon,
  file: FileIcon,
  grouping: StackIcon,
};

/** What a placeholder says in words, for the corner of an empty cover. */
const KINDS: Record<Placeholder, string> = {
  folder: "Folder",
  package: "Unity package",
  archive: "Archive",
  image: "Image",
  document: "Document",
  file: "File",
  grouping: "Group",
};

/**
 * A cover's URL, fetched once per path and shared across cards.
 *
 * `file.url` is a command per file; a page of sixty cards asks sixty times on
 * first draw and never again for the same path. Covers are stored under a
 * name made from their content, so a changed cover is a new path and never a
 * stale entry here.
 */
const urls = new Map<string, Promise<string>>();
export function urlFor(api: Api, path: string): Promise<string> {
  let held = urls.get(path);
  if (!held) {
    held = api.fileUrl(path);
    // A refusal is not remembered: the file may be back next time.
    held.catch(() => urls.delete(path));
    urls.set(path, held);
  }
  return held;
}

/** The URL for a stored cover path, or undefined while unknown or missing. */
export function useCoverUrl(api: Api, cover: string | null | undefined): string | undefined {
  const [url, setUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setUrl(undefined);
    if (!cover) return;
    urlFor(api, cover)
      .then((next) => {
        if (live) setUrl(next);
      })
      .catch(() => {
        if (live) setUrl(undefined);
      });
    return () => {
      live = false;
    };
  }, [api, cover]);
  return url;
}

/** A stored picture, or what stands in for it while there is none. */
export function Picture({ api, path, children }: {
  readonly api: Api;
  readonly path: string | null | undefined;
  readonly children?: React.ReactNode;
}): React.JSX.Element {
  const url = useCoverUrl(api, path);
  return url ? <img src={url} alt="" loading="lazy" decoding="async" /> : <>{children}</>;
}

/** Up to four covers from inside a grouping, as one tile. */
function Mosaic({ api, paths }: { readonly api: Api; readonly paths: readonly string[] }): React.JSX.Element {
  return (
    <div className="yk-mosaic" data-count={Math.min(paths.length, 4)}>
      {paths.slice(0, 4).map((path) => (
        <Picture key={path} api={api} path={path}>
          <span />
        </Picture>
      ))}
    </div>
  );
}

export interface CardProps {
  readonly api: Api;
  readonly summary: Summary;
  readonly current?: boolean;
  /** The card was chosen. */
  readonly onChoose: () => void;
  /** What it contains was asked for. Absent when it contains nothing. */
  readonly onOpen?: (() => void) | undefined;
  /** Whether it is among the chosen many. */
  readonly selected?: boolean;
  /** Whether anything is: a plain click then toggles rather than opens. */
  readonly selecting?: boolean;
  /** It was right-clicked: offer what can be done to it. */
  readonly onMenu?: ((at: Point) => void) | undefined;
  /** Mark it as a favourite, or no longer one. Absent, no heart. */
  readonly onFavourite?: ((on: boolean) => void) | undefined;
  /** Toggle it, with the click, so Shift can mean a range. Absent, no box. */
  readonly onToggle?: ((event: React.MouseEvent) => void) | undefined;
}

export function Card({
  api,
  summary,
  current = false,
  onChoose,
  onOpen,
  selected = false,
  selecting = false,
  onToggle,
  onMenu,
  onFavourite,
}: CardProps): React.JSX.Element {
  const url = useCoverUrl(api, summary.cover);
  const placeholder = placeholderFor(summary);
  const Icon = ICONS[placeholder];
  const name = titleOf(summary);
  const children = summary.children ?? 0;
  const previews = summary.previews ?? [];
  // What it is, then what it fits. The path only when neither is known: it
  // says where a thing is, which is the least useful thing to say about it.
  const facts = Object.entries(summary.facets ?? {}).filter(([field, value]) => field !== FAVOURITE && value !== "").map(([, value]) => word(value));
  const liked = isFavourite(summary);
  const terms = summary.terms ?? [];
  const under = facts.length === 0 && terms.length === 0 ? pathUnder(summary) : undefined;

  return (
    <li
      className="yk-card"
      data-current={current ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
      data-selecting={selecting ? "true" : undefined}
      data-look={keyOf({ of: "object", id: summary.id })}
      onContextMenu={menuAt(onMenu)}
    >
      <button
        type="button"
        className="yk-card-main"
        data-look-by=""
        aria-current={current ? "true" : undefined}
        onClick={(event) => {
          // While anything is chosen a click adds to the choice, as in a
          // photo library; Ctrl, Cmd and Shift choose without opening.
          if (onToggle && (selecting || event.ctrlKey || event.metaKey || event.shiftKey)) onToggle(event);
          else onChoose();
        }}
      >
        <div className="yk-cover" data-kind={url || previews.length > 0 ? undefined : placeholder}>
          {url ? (
            <img src={url} alt="" loading="lazy" decoding="async" />
          ) : previews.length > 0 ? (
            <Mosaic api={api} paths={previews} />
          ) : (
            <>
              <Icon size={32} />
              <span className="yk-cover-kind">{t(KINDS[placeholder])}</span>
            </>
          )}
        </div>
        <div className="yk-card-text">
          <div className="yk-card-name" title={name}>
            {name}
          </div>
          {facts.length > 0 && (
            <div className="yk-card-facts" title={facts.join(" · ")}>
              {facts.join(" · ")}
            </div>
          )}
          {terms.length > 0 && (
            <div className="yk-card-terms" title={terms.map((term) => term.label).join(", ")}>
              <TagIcon size={12} />
              <span>{termsLine(terms.map((term) => term.label))}</span>
            </div>
          )}
          {under && (
            <div className="yk-card-path" title={under}>
              {under}
            </div>
          )}
        </div>
      </button>
      {onToggle && (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={t("Select {name}", { name })}
          className="yk-card-check"
          onClick={onToggle}
        >
          {selected && <CheckIcon size={14} />}
        </button>
      )}
      <div className="yk-card-corner">
        {onFavourite && (
          <button
            type="button"
            className="yk-card-heart"
            aria-pressed={liked}
            aria-label={t("Favourite {name}", { name })}
            onClick={() => onFavourite(!liked)}
          >
            {liked ? <HeartFillIcon size={14} /> : <HeartIcon size={14} />}
          </button>
        )}
        {onOpen && (
          <button
            type="button"
            className="yk-card-open"
            aria-label={t("Open {name}", { name })}
            title={t("{n} inside", { n: children })}
            onClick={onOpen}
          >
            <StackIcon size={12} />
            {children}
          </button>
        )}
      </div>
    </li>
  );
}

/** The first few labels and how many more: `Airi, Manuka, Moe +9`. */
export function termsLine(labels: readonly string[], shown = 3): string {
  const head = labels.slice(0, shown).join(", ");
  return labels.length > shown ? `${head} +${labels.length - shown}` : head;
}

export interface CardGridProps {
  readonly api: Api;
  readonly rows: readonly Summary[];
  /** The chosen many, when the grid offers choosing. */
  readonly selected?: ReadonlySet<ObjectId> | undefined;
  readonly onToggle?: ((summary: Summary, index: number, event: React.MouseEvent) => void) | undefined;
  readonly size?: CardSize;
  readonly current?: ObjectId | undefined;
  readonly onChoose: (summary: Summary) => void;
  /** Offered on cards that contain something. */
  readonly onOpen?: ((summary: Summary) => void) | undefined;
  readonly label?: string;
  readonly onMenu?: ((summary: Summary, at: Point) => void) | undefined;
  readonly onFavourite?: ((summary: Summary, on: boolean) => void) | undefined;
}

/** A grid of cards. */
export function CardGrid({
  api,
  rows,
  size = "medium",
  current,
  onChoose,
  onOpen,
  label,
  selected,
  onToggle,
  onMenu,
  onFavourite,
}: CardGridProps): React.JSX.Element {
  const selecting = (selected?.size ?? 0) > 0;
  return (
    <ul className="yk-grid" data-size={size} aria-label={label}>
      {rows.map((row, index) => (
        <Card
          key={row.id}
          api={api}
          summary={row}
          current={row.id === current}
          onChoose={() => onChoose(row)}
          onOpen={onOpen && (row.children ?? 0) > 0 ? () => onOpen(row) : undefined}
          selected={selected?.has(row.id) ?? false}
          selecting={selecting}
          onToggle={onToggle ? (event) => onToggle(row, index, event) : undefined}
          onMenu={onMenu ? (at) => onMenu(row, at) : undefined}
          onFavourite={onFavourite ? (on) => onFavourite(row, on) : undefined}
        />
      ))}
    </ul>
  );
}
