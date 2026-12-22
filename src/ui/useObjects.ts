/**
 * The objects a filter matches, a page at a time.
 *
 * Holds the pages read so far and the way to the next. A request carries a
 * ticket: a slow first page arriving after a fast second filter would
 * otherwise draw the wrong library.
 */

import { useEffect, useRef, useState } from "react";

import type { Api, Filter, ObjectId, Sort, Summary } from "../plugin-host/commands.js";
import { describe } from "./problem.js";

/** How many to fetch at a time. */
export const PAGE = 60;

/** How many ids to ask for at once when every match is wanted. */
const SWEEP = 500;

/** The fields and vocabularies to bring with each object. */
export interface Detail {
  readonly fields: readonly string[];
  readonly vocabularies: readonly string[];
}

export interface Objects {
  readonly rows: readonly Summary[];
  /** How many match, read or not. */
  readonly total: number;
  readonly loading: boolean;
  readonly problem: string | undefined;
  /** Read the next page. Does nothing while one is being read. */
  readonly more: () => void;
}

export function useObjects(
  api: Api,
  filter: Filter,
  sort: Sort,
  detail: Detail | undefined,
  generation: number,
): Objects {
  const [rows, setRows] = useState<readonly Summary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const asked = useRef(0);

  // One string for the effect to compare: both are rebuilt every render.
  const key = JSON.stringify([filter, detail]);

  const read = (offset: number, ticket: number, held: readonly Summary[]): void => {
    setLoading(true);
    setProblem(undefined);
    const [askedFilter, askedDetail] = JSON.parse(key) as [Filter, Detail | null];
    page(api, askedFilter, sort, offset, askedDetail ?? undefined)
      .then((next) => {
        if (asked.current !== ticket) return;
        setRows([...held, ...next.rows]);
        setTotal(next.total);
      })
      .catch((error: unknown) => {
        if (asked.current === ticket) setProblem(describe(error));
      })
      .finally(() => {
        if (asked.current === ticket) setLoading(false);
      });
  };

  useEffect(() => {
    read(0, ++asked.current, []);
    // `key` is the filter and the detail.
  }, [api, key, sort, generation]);

  return {
    rows,
    total,
    loading,
    problem,
    more: () => {
      if (!loading) read(rows.length, asked.current, rows);
    },
  };
}

/** Every id a filter matches. */
export async function allIds(api: Api, filter: Filter): Promise<ObjectId[]> {
  const ids: ObjectId[] = [];
  for (let offset = 0; ; offset += SWEEP) {
    const found = await api.objectQuery(filter, "oldest", offset, SWEEP);
    ids.push(...found.ids);
    if (found.ids.length === 0 || ids.length >= found.total) return ids;
  }
}

async function page(
  api: Api,
  filter: Filter,
  sort: Sort,
  offset: number,
  detail: Detail | undefined,
): Promise<{ rows: Summary[]; total: number }> {
  const found = await api.objectQuery(filter, sort, offset, PAGE);
  const rows =
    found.ids.length > 0
      ? await api.objectSummaries(found.ids, detail?.fields ?? [], detail?.vocabularies ?? [])
      : [];
  // Summaries come back in the order asked, but nothing promises it; the
  // query's order is the one the person chose.
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    rows: found.ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    }),
    total: found.total,
  };
}
