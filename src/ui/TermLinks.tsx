/**
 * The terms an object points at, as rows of tokens that can be added to.
 *
 * One row per kind of link -- "fits" and "belongs to" are different facts
 * about the same avatar. A token opens the grid narrowed to everything else
 * pointing at the term; its cross takes the link away; the button at the end
 * of the row adds one. What the object contains is the grid's to show, so it
 * is a count here.
 */

import { AnchoredOverlay, Button, Token } from "@primer/react";
import { PlusIcon } from "@primer/octicons-react";
import { InlineMessage } from "@primer/react/experimental";
import { useEffect, useState } from "react";

import { label, t, tn, word } from "../i18n/index.js";
import type { Api, AppApi, Edge, FlatObject } from "../plugin-host/commands.js";
import type { Manifest } from "../plugin-host/types.js";
import { CONTAINS, offeredOn, type LinkKind } from "./links.js";
import { describe } from "./problem.js";
import { TermPicker } from "./TermPicker.js";

export interface TermLinksProps {
  readonly api: Api;
  readonly object: FlatObject;
  readonly plugins: readonly Manifest[];
  /** Absent, the links are read and not changed. */
  readonly app?: AppApi | undefined;
  readonly onChanged?: (() => void) | undefined;
  /** A term was followed. */
  readonly onTerm?: ((vocab: string, term: string) => void) | undefined;
}

/** A kind of link with the terms the object has under it. */
interface Row extends LinkKind {
  readonly terms: readonly string[];
}

const keyOf = (link: LinkKind): string => `${link.kind} ${link.vocab}`;

/** The rows to draw: what is offered, then whatever else the object points at. */
function rowsOf(edges: readonly Edge[], offered: readonly LinkKind[]): Row[] {
  const rows = new Map<string, LinkKind & { terms: string[] }>(
    offered.map((link) => [keyOf(link), { ...link, terms: [] }]),
  );
  for (const edge of edges) {
    if (edge.target !== "term") continue;
    const key = keyOf(edge);
    const row = rows.get(key) ?? { vocab: edge.vocab, kind: edge.kind, terms: [] };
    row.terms.push(edge.term);
    rows.set(key, row);
  }
  return [...rows.values()];
}

export function TermLinks({ api, app, object, plugins, onChanged, onTerm }: TermLinksProps): React.JSX.Element | null {
  const [edges, setEdges] = useState<readonly Edge[]>([]);
  const [labels, setLabels] = useState<ReadonlyMap<string, string>>(new Map());
  const [adding, setAdding] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let live = true;
    const read = async (): Promise<void> => {
      const found = await api.objectEdges(object.id);
      const vocabularies = [...new Set(found.flatMap((edge) => (edge.target === "term" ? [edge.vocab] : [])))];
      const terms = (await Promise.all(vocabularies.map((vocab) => api.termList(vocab)))).flat();
      if (!live) return;
      setEdges(found);
      setLabels(new Map(terms.map((term) => [`${term.vocab}:${term.id}`, term.label])));
    };
    read().catch((error: unknown) => {
      if (live) setProblem(describe(error));
    });
    return () => {
      live = false;
    };
  }, [api, object, reads]);

  const write = (work: Promise<unknown>): void => {
    setProblem(undefined);
    work
      .then(() => {
        setReads((n) => n + 1);
        onChanged?.();
      })
      .catch((error: unknown) => setProblem(describe(error)));
  };

  const rows = rowsOf(edges, app ? offeredOn(object, plugins) : []);
  const contains = edges.filter((edge) => edge.target === "object" && edge.kind === CONTAINS).length;

  return (
    <>
      {rows.map((row) => {
        const key = keyOf(row);
        return (
          <div className="yk-field" key={key}>
            <span className="yk-field-label">{label(key)}</span>
            <span className="yk-field-value yk-tokens">
              {row.terms.map((term) => {
                const name = labels.get(`${row.vocab}:${term}`) ?? term;
                const removal = app
                  ? { onRemove: () => write(app.objectEdgeRemove(object.id, row.kind, { target: "term", vocab: row.vocab, term })) }
                  : {};
                return onTerm ? (
                  <Token key={term} text={name} size="large" as="button" onClick={() => onTerm(row.vocab, term)} {...removal} />
                ) : (
                  <Token key={term} text={name} size="large" {...removal} />
                );
              })}
              {app && (
                <AnchoredOverlay
                  open={adding === key}
                  onOpen={() => setAdding(key)}
                  onClose={() => setAdding(undefined)}
                  renderAnchor={(props) => (
                    <Button
                      {...props}
                      size="small"
                      variant="invisible"
                      leadingVisual={PlusIcon}
                      aria-label={t("Add {what}", { what: word(key) })}
                    >
                      {t("Add")}
                    </Button>
                  )}
                >
                  <div className="yk-term-popover">
                    <TermPicker
                      api={api}
                      app={app}
                      vocab={row.vocab}
                      without={new Set(row.terms)}
                      onPick={(term) => {
                        setAdding(undefined);
                        write(app.objectEdgeAdd(object.id, row.kind, { target: "term", vocab: row.vocab, term: term.id }));
                      }}
                    />
                  </div>
                </AnchoredOverlay>
              )}
            </span>
          </div>
        );
      })}
      {contains > 0 && (
        <div className="yk-field">
          <span className="yk-field-label">{t("Holds")}</span>
          <span className="yk-field-value">{tn(contains, "1 object", "{n} objects")}</span>
        </div>
      )}
      {problem && <InlineMessage variant="warning">{problem}</InlineMessage>}
    </>
  );
}
