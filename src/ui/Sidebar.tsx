/**
 * The way around: which library, which place in it, and under those whatever
 * the current place needs, its filters or its list.
 */

import { CounterLabel, NavList } from "@primer/react";

import { t } from "../i18n/index.js";
import type { Place, PlaceRow } from "./places.js";

export interface SidebarProps {
  /** The library's name and the way to another. */
  readonly brand: React.ReactNode;
  readonly places: readonly PlaceRow[];
  readonly settings: PlaceRow;
  readonly current: Place;
  /** A number beside a place: how much is there, or is waiting. */
  readonly counts: Partial<Readonly<Record<Place, number>>>;
  readonly onGo: (place: Place) => void;
  readonly children?: React.ReactNode;
}

export function Sidebar({ brand, places, settings, current, counts, onGo, children }: SidebarProps): React.JSX.Element {
  const item = (row: PlaceRow): React.JSX.Element => {
    const count = counts[row.place];
    return (
      <NavList.Item
        key={row.place}
        href="#"
        aria-current={current === row.place ? "page" : false}
        onClick={(event: React.MouseEvent) => {
          event.preventDefault();
          onGo(row.place);
        }}
      >
        <NavList.LeadingVisual>
          <row.icon />
        </NavList.LeadingVisual>
        {row.label}
        {count !== undefined && count > 0 && (
          <NavList.TrailingVisual>
            {row.place === "review" ? <CounterLabel scheme="primary">{count}</CounterLabel> : <span className="yk-facet-count">{count}</span>}
          </NavList.TrailingVisual>
        )}
      </NavList.Item>
    );
  };

  return (
    <nav className="yk-sidebar" aria-label={t("Library")}>
      {brand}
      <NavList aria-label={t("Places")}>{places.map(item)}</NavList>
      <div className="yk-sidebar-more">{children}</div>
      <NavList aria-label={t("Settings")} className="yk-sidebar-end">
        {item(settings)}
      </NavList>
    </nav>
  );
}
