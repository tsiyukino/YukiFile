/**
 * What the library holds, as a grid of covers or a table.
 *
 * `2026-09-01_ui-primer-not-github-clone.md`: the original problem was not
 * being able to tell what anything was without opening it, so thumbnails are
 * load-bearing and the main view is a grid of them.
 *
 * # Two ways of looking, one query
 *
 * With nothing chosen in the sidebar the grid is one level of the tree a
 * plugin built: the top, or inside whatever was opened, with a breadcrumb
 * trail back up. With something chosen it is flat, across the whole library,
 * because a match three groupings deep is as much a match as one at the top.
 * Both go through `object.query`, so the sort applies to either.
 *
 * Where the grid has walked to, how it is sorted and how large the cards are
 * belong to the shell, which keeps them while an object page is open. A
 * person who opened something from the third row of `Clothing` comes back to
 * `Clothing`, not to the top.
 */

import { ActionList, ActionMenu, Button, IconButton, SegmentedControl, Spinner, Text, Token } from "@primer/react";
import { BookmarkIcon, InfoIcon, ListUnorderedIcon, SortAscIcon } from "@primer/octicons-react";
import { Blankslate } from "@primer/react/experimental";
import { useEffect, useRef, useState } from "react";

import { t, tn } from "../i18n/index.js";
import type { Api, ObjectId, Sort, Summary } from "../plugin-host/commands.js";
import { CardGrid, type CardSize } from "./Card.js";
import type { Command, Point } from "./command.js";
import { chipsOf, FAVOURITE, filterFor, isNarrowed, NOTHING, type Narrowing } from "./filters.js";
import { titleOf } from "./grid.js";
import { ListView } from "./ListView.js";
import { describe } from "./problem.js";
import { Trail } from "./Trail.js";
import { allIds, useObjects, type Detail } from "./useObjects.js";

/** One step of where the grid has walked to. */
export interface Crumb {
  readonly id: ObjectId;
  readonly name: string;
}

export const SORTS: readonly { readonly value: Sort; readonly label: string }[] = [
  { value: "name", label: "Name" },
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
];

/** How the objects are drawn: cards of a size, or rows. */
export type Layout = CardSize | "list";

/** The library setting the layout is kept under, beside `theme`. */
export const LAYOUT = "grid.card_size";

/** The layout a stored setting names, with anything else read as medium. */
export function layoutFrom(stored: string | null): Layout {
  return stored === "small" || stored === "large" || stored === "list" ? stored : "medium";
}

const LAYOUTS: readonly { readonly value: Layout; readonly label: string; readonly says: string }[] = [
  { value: "small", label: "S", says: "Small cards" },
  { value: "medium", label: "M", says: "Medium cards" },
  { value: "large", label: "L", says: "Large cards" },
  { value: "list", label: "", says: "List" },
];

export interface ObjectGridProps {
  readonly api: Api;
  /** What the sidebar and the search box chose. */
  readonly narrowing: Narrowing;
  readonly onNarrow: (narrowing: Narrowing) => void;
  /** Where in the tree the grid is, top first. Ignored while narrowed. */
  readonly trail: readonly Crumb[];
  readonly onTrail: (trail: readonly Crumb[]) => void;
  readonly sort: Sort;
  readonly onSort: (sort: Sort) => void;
  readonly size: Layout;
  readonly onSize: (size: Layout) => void;
  /** Term ids to the names the sidebar showed, for the chips. */
  readonly labels: ReadonlyMap<string, string>;
  /** An object was chosen: show its page. */
  readonly onChoose: (id: ObjectId) => void;
  /** The object last opened, marked so the eye finds its place again. */
  readonly current?: ObjectId | undefined;
  /** Changes when the library does. */
  readonly generation: number;
  /** What cards say under their names: these fields and these vocabularies. */
  readonly detail?: Detail | undefined;
  /** Further fields worth a column when drawn as a list. */
  readonly columns?: readonly string[] | undefined;
  /** The chosen many. Absent, the grid offers no choosing. */
  readonly selected?: ReadonlySet<ObjectId> | undefined;
  readonly onSelected?: ((next: ReadonlySet<ObjectId>) => void) | undefined;
  /** Ways to fill an empty library. */
  readonly offers?: readonly Command[];
  /** An object was right-clicked. */
  readonly onMenu?: ((summary: Summary, at: Point) => void) | undefined;
  /** An object's heart was pressed. Absent, no hearts are drawn. */
  readonly onFavourite?: ((summary: Summary, on: boolean) => void) | undefined;
  /** Keep what is chosen as a view. */
  readonly onSave?: (() => void) | undefined;
}

const NO_DETAIL: Detail = { fields: [], vocabularies: [] };

export function ObjectGrid(props: ObjectGridProps): React.JSX.Element {
  const { api, narrowing, onNarrow, trail, onTrail, sort, size, labels, onChoose, current, generation } = props;
  const { detail = NO_DETAIL, columns = [], selected, onSelected, onMenu } = props;

  const narrowed = isNarrowed(narrowing);
  const here = trail[trail.length - 1];
  const filter = filterFor(narrowing, narrowed ? null : (here?.id ?? null));
  const list = size === "list";
  const wanted = list ? { ...detail, fields: [...new Set([...detail.fields, ...columns])] } : detail;
  const read = props.onFavourite ? { ...wanted, fields: [...wanted.fields, FAVOURITE] } : wanted;
  const { rows, total, loading, problem, more } = useObjects(api, filter, sort, read, generation);

  // Reaching the bottom asks for the next page, as the button would. Not
  // every environment has the observer; the button is always there.
  const sentinel = useRef<HTMLDivElement>(null);
  const moreRef = useRef(more);
  moreRef.current = more;
  const short = rows.length < total;
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !short || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) moreRef.current();
      },
      { rootMargin: "600px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [short, rows.length]);

  const enter = (summary: Summary): void => onTrail([...trail, { id: summary.id, name: titleOf(summary) }]);

  // Shift chooses everything between the last card toggled and this one, as
  // a file manager does; the others toggle one.
  const anchor = useRef<number | undefined>(undefined);
  const toggle = (summary: Summary, index: number, event: React.MouseEvent): void => {
    if (!selected || !onSelected) return;
    const next = new Set(selected);
    const from = anchor.current;
    if (event.shiftKey && from !== undefined && from < rows.length) {
      const [low, high] = from < index ? [from, index] : [index, from];
      for (const row of rows.slice(low, high + 1)) next.add(row.id);
    } else if (!next.delete(summary.id)) {
      next.add(summary.id);
    }
    anchor.current = index;
    onSelected(next);
  };

  // Choosing something that holds others goes in, as a folder does anywhere
  // else; its own page is the button beside the trail. Among results there is
  // no trail to follow, so there it opens the page.
  const choose = (summary: Summary): void => {
    if (!narrowed && (summary.children ?? 0) > 0) enter(summary);
    else onChoose(summary.id);
  };

  const drawn = {
    api,
    rows,
    current,
    label: narrowed ? t("Results") : (here?.name ?? t("Library")),
    onChoose: choose,
    onOpen: narrowed ? undefined : enter,
    selected,
    onToggle: selected && onSelected ? toggle : undefined,
    onMenu,
  };

  return (
    <div>
      <div className="yk-grid-toolbar">
        <div className="yk-grid-title">
          {narrowed ? (
            <Text as="h2" weight="semibold" size="large" style={{ margin: 0 }}>
              {t("Results")}
            </Text>
          ) : (
            <Trail root={t("Library")} steps={trail.map((crumb) => crumb.name)} onStep={(depth) => onTrail(trail.slice(0, depth))} />
          )}
          <span className="yk-grid-count">{tn(total, "1 object", "{n} objects")}</span>
        </div>

        {selected && onSelected && selected.size > 0 && (
          <SelectAll api={api} total={total} filter={filter} onIds={(ids) => onSelected(new Set([...selected, ...ids]))} />
        )}
        {!narrowed && here && (
          <IconButton
            icon={InfoIcon}
            size="small"
            variant="invisible"
            aria-label={t("Details of {name}", { name: here.name })}
            onClick={() => onChoose(here.id)}
          />
        )}
        <SortMenu sort={sort} onSort={props.onSort} />
        <SegmentedControl
          aria-label={t("Layout")}
          size="small"
          onChange={(index) => props.onSize(LAYOUTS[index]?.value ?? "medium")}
        >
          {LAYOUTS.map((option) =>
            option.value === "list" ? (
              <SegmentedControl.IconButton
                key={option.value}
                icon={ListUnorderedIcon}
                selected={list}
                aria-label={t(option.says)}
              />
            ) : (
              <SegmentedControl.Button key={option.value} selected={option.value === size} aria-label={t(option.says)}>
                {option.label}
              </SegmentedControl.Button>
            ),
          )}
        </SegmentedControl>
      </div>

      <Chips narrowing={narrowing} labels={labels} onNarrow={onNarrow} onSave={props.onSave} />

      {problem ? (
        <Text>{problem}</Text>
      ) : !loading && rows.length === 0 ? (
        <Nothing narrowed={narrowed} inside={here !== undefined} offers={props.offers ?? []} />
      ) : size === "list" ? (
        <ListView {...drawn} detail={wanted} />
      ) : (
        <CardGrid {...drawn} size={size} onFavourite={props.onFavourite} />
      )}

      <div ref={sentinel} />
      {loading && (
        <div className="yk-grid-more">
          <Spinner size="small" aria-label={t("Loading objects")} />
        </div>
      )}
      {!loading && !problem && short && (
        <div className="yk-grid-more">
          <Button onClick={more}>{t("Show more")}</Button>
        </div>
      )}
    </div>
  );
}

/**
 * Every match, not only the loaded pages: selecting "all forty-two
 * Clothing" should not depend on how far a person scrolled.
 */
function SelectAll({
  api,
  total,
  filter,
  onIds,
}: {
  readonly api: Api;
  readonly total: number;
  readonly filter: Parameters<Api["objectQuery"]>[0];
  readonly onIds: (ids: readonly ObjectId[]) => void;
}): React.JSX.Element {
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const select = (): void => {
    setWorking(true);
    setProblem(undefined);
    allIds(api, filter)
      .then(onIds)
      .catch((error: unknown) => setProblem(describe(error)))
      .finally(() => setWorking(false));
  };
  return (
    <>
      {problem && <Text size="small">{problem}</Text>}
      <Button size="small" variant="invisible" disabled={working} onClick={select}>
        {working ? t("Selecting…") : t("Select all {n}", { n: total })}
      </Button>
    </>
  );
}

function SortMenu({ sort, onSort }: { readonly sort: Sort; readonly onSort: (sort: Sort) => void }): React.JSX.Element {
  return (
    <ActionMenu>
      <ActionMenu.Button size="small" leadingVisual={SortAscIcon}>
        {t(SORTS.find((option) => option.value === sort)?.label ?? "Name")}
      </ActionMenu.Button>
      <ActionMenu.Overlay width="small">
        <ActionList selectionVariant="single" aria-label={t("Sort by")}>
          {SORTS.map((option) => (
            <ActionList.Item key={option.value} selected={option.value === sort} onSelect={() => onSort(option.value)}>
              {t(option.label)}
            </ActionList.Item>
          ))}
        </ActionList>
      </ActionMenu.Overlay>
    </ActionMenu>
  );
}

function Chips({
  narrowing,
  labels,
  onNarrow,
  onSave,
}: Pick<ObjectGridProps, "narrowing" | "labels" | "onNarrow" | "onSave">): React.JSX.Element | null {
  const chips = chipsOf(narrowing, labels);
  if (chips.length === 0) return null;
  return (
    <div className="yk-chips" aria-label={t("Chosen filters")}>
      {chips.map((chip) => (
        <Token key={chip.key} text={chip.label} size="large" onRemove={() => onNarrow(chip.remove(narrowing))} />
      ))}
      <Button size="small" variant="invisible" onClick={() => onNarrow(NOTHING)}>
        {t("Clear all")}
      </Button>
      {onSave && (
        <Button size="small" variant="invisible" leadingVisual={BookmarkIcon} onClick={onSave}>
          {t("Save this view")}
        </Button>
      )}
    </div>
  );
}

/** What an empty grid says, which depends on why it is empty. */
function Nothing({ narrowed, inside, offers }: {
  readonly narrowed: boolean;
  readonly inside: boolean;
  readonly offers: readonly Command[];
}): React.JSX.Element {
  const [heading, description] = narrowed
    ? [t("Nothing matches"), t("Nothing in the library has everything chosen. Remove a filter to widen it.")]
    : inside
      ? [t("Nothing inside"), t("This holds nothing the library has recorded.")]
      : [
          t("This library holds no objects yet"),
          t("Scan the folder to fill it, or drag files onto the window. Another library opens from its name at the top left."),
        ];
  return (
    <div className="yk-empty">
      <Blankslate>
        <Blankslate.Heading>{heading}</Blankslate.Heading>
        <Blankslate.Description>{description}</Blankslate.Description>
      </Blankslate>
      {!narrowed && !inside && offers.length > 0 && (
        <ul className="yk-offers">
          {offers.map((offer) => (
            <li key={offer.key}>
              <button type="button" disabled={offer.disabled} onClick={offer.run}>
                <offer.icon size={20} />
                <span className="yk-offer-name">{offer.label}</span>
                <span className="yk-muted">{offer.about ?? offer.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
