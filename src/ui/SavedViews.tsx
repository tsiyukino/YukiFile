/**
 * The favourites and the saved views, at the top of the library's sidebar.
 *
 * Each shows how many it holds now, which is what makes one worth saving:
 * "not sorted yet: 12" is a list of work, and it is empty when the work is
 * done.
 */

import { IconButton } from "@primer/react";
import { BookmarkIcon, HeartIcon, KebabHorizontalIcon, PencilIcon, SyncIcon, TrashIcon, type Icon } from "@primer/octicons-react";
import { useCallback, useEffect, useState } from "react";

import { t } from "../i18n/index.js";
import type { Api, AppApi, Sort } from "../plugin-host/commands.js";
import type { Ask } from "./ask.js";
import { menuAt, type Command, type Point, type Report } from "./command.js";
import { FAVOURITES } from "./favourite.js";
import { filterFor, isNarrowed, type Narrowing } from "./filters.js";
import { ContextMenu } from "./Menu.js";
import { describe } from "./problem.js";
import { freshId, keyOf, sameNarrowing, viewsFrom, written, type SavedView } from "./views.js";

export interface Views {
  readonly views: readonly SavedView[];
  /** Keep what the grid is narrowed to, under a name the person gives. */
  readonly save: (narrowing: Narrowing, sort: Sort) => Promise<void>;
  readonly rename: (view: SavedView) => Promise<void>;
  readonly change: (view: SavedView, narrowing: Narrowing, sort: Sort) => Promise<void>;
  readonly remove: (view: SavedView) => Promise<void>;
}

export function useViews(app: AppApi, ask: Ask, onReport: (report: Report) => void): Views {
  const [views, setViews] = useState<readonly SavedView[]>([]);
  const read = useCallback(
    () =>
      app
        .settingAll()
        .then((settings) => setViews(viewsFrom(settings)))
        .catch(() => undefined),
    [app],
  );
  useEffect(() => void read(), [read]);

  const store = async (id: string, value: string, said: string): Promise<void> => {
    try {
      await app.settingSet(keyOf(id), value);
      await read();
      onReport({ tone: "success", title: said });
    } catch (error: unknown) {
      onReport({ tone: "critical", title: t("The view was not saved"), detail: describe(error) });
    }
  };

  return {
    views,
    save: async (narrowing, sort) => {
      const name = await ask.text({ title: t("Save this view"), label: t("Name"), help: t("It shows in the sidebar, with how many it holds."), action: t("Save") });
      if (name === undefined) return;
      const id = freshId(views);
      await store(id, written({ id, name, narrowing, sort }), t("Saved the view {name}", { name }));
    },
    rename: async (view) => {
      const name = await ask.text({ title: t("Rename {name}", { name: view.name }), label: t("New name"), value: view.name, action: t("Rename") });
      if (name === undefined || name === view.name) return;
      await store(view.id, written({ ...view, name }), t("Renamed to {name}", { name }));
    },
    change: (view, narrowing, sort) => store(view.id, written({ ...view, narrowing, sort }), t("Saved the view {name}", { name: view.name })),
    remove: (view) => store(view.id, "", t("Removed the view {name}", { name: view.name })),
  };
}

export interface SavedViewsProps {
  readonly api: Api;
  readonly held: Views;
  readonly narrowing: Narrowing;
  readonly sort: Sort;
  readonly onShow: (narrowing: Narrowing, sort?: Sort) => void;
  readonly generation: number;
}

export function SavedViews({ api, held, narrowing, sort, onShow, generation }: SavedViewsProps): React.JSX.Element {
  const { views } = held;
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    let live = true;
    const count = (key: string, wanted: Narrowing): Promise<readonly [string, number]> =>
      api.objectQuery(filterFor(wanted, null), "name", 0, 1).then((page) => [key, page.total] as const);
    Promise.all([count("", FAVOURITES), ...views.map((view) => count(view.id, view.narrowing))])
      .then((next) => {
        if (live) setCounts(new Map(next));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, views, generation]);

  const [menu, setMenu] = useState<{ readonly view: SavedView; readonly at: Point } | undefined>(undefined);
  const commandsFor = (view: SavedView): Command[] => [
    { key: "rename", group: "change", label: t("Rename…"), icon: PencilIcon, run: () => void held.rename(view) },
    {
      key: "change",
      group: "change",
      label: t("Make it what is chosen now"),
      icon: SyncIcon,
      disabled: !isNarrowed(narrowing) || sameNarrowing(narrowing, view.narrowing),
      run: () => void held.change(view, narrowing, sort),
    },
    { key: "remove", group: "remove", label: t("Remove this view"), icon: TrashIcon, danger: true, run: () => void held.remove(view) },
  ];

  const row = (key: string, name: string, Drawn: Icon, wanted: Narrowing, view?: SavedView): React.JSX.Element => (
    <li key={key} className="yk-view" onContextMenu={menuAt(view && ((at) => setMenu({ view, at })))}>
      <button
        type="button"
        className="yk-view-name"
        aria-current={sameNarrowing(narrowing, wanted) ? "true" : undefined}
        onClick={() => onShow(wanted, view?.sort)}
      >
        <Drawn size={16} />
        <span>{name}</span>
        {/* The space is for whoever hears it read out as one name. */}
        {" "}
        <span className="yk-facet-count">{counts.get(key) ?? ""}</span>
      </button>
      {view && (
        <IconButton
          icon={KebabHorizontalIcon}
          size="small"
          variant="invisible"
          aria-label={t("What to do with {name}", { name })}
          onClick={(event: React.MouseEvent<HTMLElement>) => {
            const { left, bottom } = event.currentTarget.getBoundingClientRect();
            setMenu({ view, at: { x: left, y: bottom } });
          }}
        />
      )}
    </li>
  );

  return (
    <>
      <ul className="yk-views" aria-label={t("Views")}>
        {row("", t("Favourites"), HeartIcon, FAVOURITES)}
        {views.map((view) => row(view.id, view.name, BookmarkIcon, view.narrowing, view))}
      </ul>
      {menu && <ContextMenu at={menu.at} label={menu.view.name} commands={commandsFor(menu.view)} onClose={() => setMenu(undefined)} />}
    </>
  );
}
