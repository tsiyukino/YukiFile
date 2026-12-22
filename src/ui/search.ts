/**
 * Finding things by typing: objects by what the library knows of them, and
 * names by any spelling they go by.
 *
 * The command palette and the box that links one object to another both ask
 * this, so both find the same things.
 */

import { useEffect, useState } from "react";

import type { Api, Summary, TermDetail } from "../plugin-host/commands.js";
import { matching } from "./TermPicker.js";

/** How long typing settles before it is asked about. */
const SETTLE = 120;

/** The objects matching what was typed, a few at most. Empty text finds none. */
export function useFoundObjects(api: Api, typed: string, limit: number): readonly Summary[] {
  const [found, setFound] = useState<readonly Summary[]>([]);
  const text = typed.trim();

  useEffect(() => {
    if (text === "") {
      setFound([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      api
        .objectQuery({ text }, "name", 0, limit)
        .then(async ({ ids }) => (ids.length > 0 ? api.objectSummaries(ids) : []))
        .then((rows) => {
          if (live) setFound(rows);
        })
        // A search that failed finds nothing; the next keystroke asks again.
        .catch(() => {
          if (live) setFound([]);
        });
    }, SETTLE);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, text, limit]);

  return found;
}

/** A term with the vocabulary it is in. */
export interface FoundTerm extends TermDetail {
  readonly vocab: string;
}

/** The names matching what was typed, across every vocabulary. */
export function useFoundTerms(api: Api, typed: string, limit: number): readonly FoundTerm[] {
  const [terms, setTerms] = useState<readonly FoundTerm[]>([]);

  // Read once: a library's names are hundreds, not hundreds of thousands.
  useEffect(() => {
    let live = true;
    api
      .termVocabularies()
      .then((vocabularies) =>
        Promise.all(
          vocabularies.map(async (vocab) => (await api.termDetails(vocab)).map((term) => ({ ...term, vocab }))),
        ),
      )
      .then((read) => {
        if (live) setTerms(read.flat());
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api]);

  return typed.trim() === "" ? [] : (matching(terms, typed) as FoundTerm[]).slice(0, limit);
}
