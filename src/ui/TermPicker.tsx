/**
 * Finding a term by typing, and making it when it is not there.
 *
 * Matches a label or any other name a term goes by, so an avatar is found in
 * whichever script the person thinks of it in. When nothing is called exactly
 * what was typed, the last row offers to make it: tagging something new is
 * one act, not a trip to another page first.
 */

import { ActionList, Spinner, Text, TextInput } from "@primer/react";
import { PlusIcon, SearchIcon, TagIcon } from "@primer/octicons-react";
import { InlineMessage } from "@primer/react/experimental";
import { useEffect, useState } from "react";

import { t, word } from "../i18n/index.js";
import type { Api, AppApi, TermDetail } from "../plugin-host/commands.js";
import { describe } from "./problem.js";

/** How many matches are listed before typing more is the way on. */
const SHOWN = 40;

/** The terms matching what was typed, by any of their names. */
export function matching(terms: readonly TermDetail[], typed: string): TermDetail[] {
  const needle = typed.trim().toLowerCase();
  if (needle === "") return [...terms];
  return terms.filter((term) => [term.label, term.id, ...term.aliases].some((name) => name.toLowerCase().includes(needle)));
}

/** Whether some term is already called exactly this. */
export function taken(terms: readonly TermDetail[], typed: string): boolean {
  const name = typed.trim().toLowerCase();
  return terms.some((term) => [term.label, term.id, ...term.aliases].some((held) => held.toLowerCase() === name));
}

export interface TermPickerProps {
  readonly api: Api;
  readonly app: AppApi;
  readonly vocab: string;
  /** The term that is chosen, marked in the list. */
  readonly chosen?: string | undefined;
  /** Terms not worth offering: the object has them already. */
  readonly without?: ReadonlySet<string> | undefined;
  /** Whether a name nothing has may become a term. */
  readonly creates?: boolean;
  /** For a dialog to send focus to; without one the box takes it itself. */
  readonly inputRef?: React.RefObject<HTMLInputElement | null> | undefined;
  readonly onPick: (term: { readonly id: string; readonly label: string }) => void;
}

export function TermPicker({
  api,
  app,
  vocab,
  chosen,
  without,
  creates = true,
  inputRef,
  onPick,
}: TermPickerProps): React.JSX.Element {
  const [terms, setTerms] = useState<TermDetail[] | undefined>(undefined);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    api
      .termDetails(vocab)
      .then((found) => {
        if (live) setTerms(found);
      })
      .catch((error: unknown) => {
        if (live) setProblem(describe(error));
      });
    return () => {
      live = false;
    };
  }, [api, vocab]);

  const offered = matching(terms ?? [], typed).filter((term) => !without?.has(term.id));
  const shown = offered.slice(0, SHOWN);
  const name = typed.trim();
  const creatable = creates && terms !== undefined && name !== "" && !taken(terms, name);

  const create = (): void => {
    setProblem(undefined);
    app
      .termCreate(vocab, name)
      .then((made) => {
        setTerms((held) => [...(held ?? []), { id: made.id, label: made.label, aliases: [], uses: 0 }]);
        onPick(made);
      })
      .catch((error: unknown) => setProblem(describe(error)));
  };

  const find = t("Find {what}", { what: word(vocab) });
  return (
    <div className="yk-term-picker">
      <TextInput
        block
        ref={inputRef ?? null}
        autoFocus={inputRef === undefined}
        leadingVisual={SearchIcon}
        aria-label={find}
        placeholder={find}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          const [first] = shown;
          if (creatable && !first) create();
          else if (first && name !== "") onPick(first);
        }}
      />
      <div className="yk-term-pick">
        {!terms && !problem && <Spinner size="small" aria-label={t("Reading the names")} />}
        <ActionList selectionVariant="single" role="listbox" aria-label={word(vocab)} variant="inset">
          {shown.map((term) => (
            <ActionList.Item key={term.id} selected={chosen === term.id} onSelect={() => onPick(term)}>
              <ActionList.LeadingVisual>
                <TagIcon />
              </ActionList.LeadingVisual>
              {term.label}
              {term.aliases.length > 0 && (
                <ActionList.Description truncate>{term.aliases.slice(0, 3).join(" · ")}</ActionList.Description>
              )}
              <ActionList.TrailingVisual>
                <span className="yk-facet-count">{term.uses}</span>
              </ActionList.TrailingVisual>
            </ActionList.Item>
          ))}
          {creatable && (
            <ActionList.Item onSelect={create}>
              <ActionList.LeadingVisual>
                <PlusIcon />
              </ActionList.LeadingVisual>
              {t("Create “{name}”", { name })}
            </ActionList.Item>
          )}
        </ActionList>
        {terms && shown.length === 0 && !creatable && (
          <Text as="p" size="small" className="yk-muted yk-facet-note">
            {name === "" ? t("None yet. Type a name to make the first.") : t("Nothing is called that.")}
          </Text>
        )}
      </div>
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
    </div>
  );
}
