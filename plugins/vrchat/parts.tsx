/** What the plugin's own pages share. */

import { useEffect, useState } from "react";

import { label, t } from "../../src/i18n/index.js";
import type { Api, ObjectId, Summary } from "../../src/plugin-host/commands.js";
import { ui } from "../../src/ui/kit.js";
import { describe as problemIn } from "../../src/ui/problem.js";
import { shelvesOf } from "./wardrobe.js";
import "./vrchat.css";

const { CardGrid, CounterLabel } = ui;

const FIELDS = ["category", "vendor"];

/** Read something, and again when the library changes. */
export function useRead<T>(
  read: () => Promise<T>,
  keys: readonly unknown[],
): { readonly value: T | undefined; readonly problem: string | undefined } {
  const [state, setState] = useState<{ value: T | undefined; problem: string | undefined }>({ value: undefined, problem: undefined });
  useEffect(() => {
    let live = true;
    read()
      .then((value) => {
        if (live) setState({ value, problem: undefined });
      })
      .catch((error: unknown) => {
        if (live) setState({ value: undefined, problem: problemIn(error) });
      });
    return () => {
      live = false;
    };
    // `read` is made anew on every render; `keys` is what it depends on.
  }, keys);
  return state;
}

export const summariesOf = (api: Api, ids: readonly ObjectId[]): Promise<Summary[]> =>
  ids.length === 0 ? Promise.resolve([]) : api.objectSummaries(ids, FIELDS, []);

export function Shelf({
  name,
  count,
  children,
}: {
  readonly name: string;
  readonly count: number;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="vrc-shelf">
      <h3>
        {name} <CounterLabel>{count}</CounterLabel>
      </h3>
      {children}
    </div>
  );
}

/** Products on a shelf for each category. */
export function Shelves({
  api,
  rows,
  onChoose,
  selected,
  onToggle,
}: {
  readonly api: Api;
  readonly rows: readonly Summary[];
  readonly onChoose: (row: Summary) => void;
  /** Products picked out, where picking is offered. */
  readonly selected?: ReadonlySet<ObjectId> | undefined;
  readonly onToggle?: ((row: Summary) => void) | undefined;
}): React.JSX.Element {
  return (
    <>
      {shelvesOf(rows).map(({ category, rows: held }) => (
        <Shelf key={category} name={category === "" ? t("Not sorted yet") : label(category)} count={held.length}>
          <CardGrid api={api} rows={held} size="small" onChoose={onChoose} selected={selected} onToggle={onToggle} />
        </Shelf>
      ))}
    </>
  );
}
