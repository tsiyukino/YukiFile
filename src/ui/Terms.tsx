/**
 * The names a library uses, and everything that points at one.
 *
 * A vocabulary is a controlled list -- the avatars, a person's own tags -- and
 * a term is one name in it with the other spellings it goes by. The list is
 * where a new one is made; a term's page is where it is renamed, given
 * another spelling, folded into the one it turned out to be, or deleted, with
 * everything pointing at it below.
 */

import { ActionList, Button, CounterLabel, Dialog, FormControl, Heading, Select, Spinner, Stack, Text, TextInput, Token } from "@primer/react";
import { FilterIcon, GitMergeIcon, PencilIcon, PlusIcon, SearchIcon, TrashIcon } from "@primer/octicons-react";
import { Blankslate, InlineMessage } from "@primer/react/experimental";
import { useEffect, useRef, useState } from "react";

import { label as labelOf, t, tn, word } from "../i18n/index.js";
import type { Api, AppApi, ObjectId, Pointer, Summary, TermDetail } from "../plugin-host/commands.js";
import type { Ask } from "./ask.js";
import { CardGrid } from "./Card.js";
import type { Report } from "./command.js";
import { PageHead } from "./PageHead.js";
import { describe } from "./problem.js";
import { matching, TermPicker } from "./TermPicker.js";
import { byKind, objectsPointing } from "./vocabulary.js";

/** Which term: a vocabulary and an id in it. */
export interface TermRef {
  readonly vocab: string;
  readonly id: string;
}

// --- the list -------------------------------------------------------------

export interface TermListProps {
  readonly api: Api;
  readonly app: AppApi;
  /** Vocabularies the plugins declare, offered before anything is in them. */
  readonly declared: readonly string[];
  readonly generation: number;
  readonly selected: TermRef | undefined;
  readonly onSelect: (term: TermRef) => void;
  readonly onChanged: () => void;
}

export function TermList(props: TermListProps): React.JSX.Element {
  const { api, app, declared, generation, selected, onSelect, onChanged } = props;
  const [vocabularies, setVocabularies] = useState<readonly string[]>(declared);
  const [chosen, setChosen] = useState<string | undefined>(selected?.vocab);
  const [terms, setTerms] = useState<readonly TermDetail[] | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [typed, setTyped] = useState("");

  // A term opened from elsewhere, the palette say, brings its vocabulary.
  useEffect(() => {
    if (selected) setChosen(selected.vocab);
  }, [selected]);

  const vocab = chosen !== undefined && vocabularies.includes(chosen) ? chosen : vocabularies[0];

  useEffect(() => {
    let live = true;
    api
      .termVocabularies()
      .then((held) => {
        if (live) setVocabularies([...new Set([...declared, ...held])]);
      })
      .catch((error: unknown) => {
        if (live) setProblem(describe(error));
      });
    return () => {
      live = false;
    };
    // `declared` comes from the manifests, which change only with the library.
  }, [api, generation]);

  useEffect(() => {
    if (vocab === undefined) return;
    let live = true;
    setTerms(undefined);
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
  }, [api, generation, vocab]);

  if (problem) return <p className="yk-danger yk-facet-note">{problem}</p>;
  if (vocab === undefined) {
    return <p className="yk-muted yk-facet-note">{t("This library holds no vocabulary, and no plugin brings one.")}</p>;
  }

  const name = typed.trim();
  const shown = matching(terms ?? [], typed);
  const create = (): void => {
    app
      .termCreate(vocab, name)
      .then((made) => {
        setTyped("");
        onSelect({ vocab, id: made.id });
        onChanged();
      })
      .catch((error: unknown) => setProblem(describe(error)));
  };

  return (
    <Stack gap="condensed" className="yk-sidebar-form">
      {vocabularies.length > 1 && (
        <FormControl>
          <FormControl.Label>{t("Vocabulary")}</FormControl.Label>
          <Select value={vocab} onChange={(event) => setChosen(event.target.value)} block>
            {vocabularies.map((held) => (
              <Select.Option key={held} value={held}>
                {labelOf(held)}
              </Select.Option>
            ))}
          </Select>
        </FormControl>
      )}
      <TextInput
        size="small"
        block
        leadingVisual={SearchIcon}
        placeholder={t("Find or create {what}", { what: word(vocab) })}
        aria-label={t("Find or create {what}", { what: word(vocab) })}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing && shown.length === 0 && name !== "") create();
        }}
      />
      {terms === undefined && <Spinner size="small" aria-label={t("Reading the names")} />}
      <ActionList selectionVariant="single" role="listbox" aria-label={labelOf(vocab)} variant="inset">
        {shown.map((term) => (
          <ActionList.Item
            key={term.id}
            selected={selected?.vocab === vocab && selected.id === term.id}
            onSelect={() => onSelect({ vocab, id: term.id })}
          >
            {term.label}
            <ActionList.TrailingVisual>
              <span className="yk-facet-count">{term.uses}</span>
            </ActionList.TrailingVisual>
          </ActionList.Item>
        ))}
        {name !== "" && !shown.some((term) => term.label.toLowerCase() === name.toLowerCase()) && (
          <ActionList.Item onSelect={create}>
            <ActionList.LeadingVisual>
              <PlusIcon />
            </ActionList.LeadingVisual>
            {t("Create “{name}”", { name })}
          </ActionList.Item>
        )}
      </ActionList>
      {terms?.length === 0 && name === "" && (
        <p className="yk-muted yk-facet-note">{t("None yet. Type a name to make the first.")}</p>
      )}
    </Stack>
  );
}

// --- the page -----------------------------------------------------------

export interface TermPageProps {
  readonly api: Api;
  readonly app: AppApi;
  readonly ask: Ask;
  readonly term: TermRef;
  readonly generation: number;
  /** An object in the list was chosen: open it. */
  readonly onSelect: (id: ObjectId) => void;
  /** Show everything pointing at the term in the grid, with its filters. */
  readonly onShowInGrid: (term: TermRef) => void;
  /** Another term is on the page now, or none: this one was merged or deleted. */
  readonly onTerm: (term: TermRef | undefined) => void;
  readonly onChanged: () => void;
  readonly onReport: (report: Report) => void;
  /** Fields cards say under their names. */
  readonly fields?: readonly string[];
}

interface Held {
  readonly detail: TermDetail | undefined;
  readonly pointers: readonly Pointer[];
  readonly objects: readonly Summary[];
}

export function TermPage(props: TermPageProps): React.JSX.Element {
  const { api, app, ask, term, generation, onSelect, onShowInGrid, onTerm, onChanged, onReport, fields = [] } = props;
  const [held, setHeld] = useState<Held | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [merging, setMerging] = useState(false);
  const mergeInput = useRef<HTMLInputElement>(null);
  const what = word(term.vocab);

  useEffect(() => {
    let live = true;
    setProblem(undefined);
    const read = async (): Promise<void> => {
      const [details, pointers] = await Promise.all([api.termDetails(term.vocab), api.termObjects(term.vocab, term.id)]);
      const ids = objectsPointing([...pointers]);
      // On a term's own page its vocabulary would say the same term on every
      // card; the fields still say what each thing is.
      const objects = ids.length > 0 ? await api.objectSummaries(ids, fields, []) : [];
      if (live) setHeld({ detail: details.find((candidate) => candidate.id === term.id), pointers, objects });
    };
    read().catch((error: unknown) => {
      if (live) setProblem(describe(error));
    });
    return () => {
      live = false;
    };
    // `fields` comes from the manifests, which change only with the library.
  }, [api, term.vocab, term.id, generation]);

  if (problem) return <InlineMessage variant="critical">{problem}</InlineMessage>;
  if (!held) return <Spinner aria-label={t("Reading the name")} />;
  const { detail } = held;
  if (!detail) {
    // The vocabulary no longer holds it. A page that drew an empty list
    // would read as "nothing fits it", which is a different fact.
    return (
      <Blankslate>
        <Blankslate.Heading>{t("No such name")}</Blankslate.Heading>
        <Blankslate.Description>{t("The library no longer holds {id}. Pick another from the list.", { id: term.id })}</Blankslate.Description>
      </Blankslate>
    );
  }

  /** Do it, say so, re-read. What was refused is said and changes nothing. */
  const change = (work: () => Promise<string | undefined>): void =>
    void work()
      .then((said) => {
        if (said === undefined) return;
        onReport({ tone: "success", title: said, undo: "term." });
        onChanged();
      })
      .catch((error: unknown) => onReport({ tone: "critical", title: t("Nothing was changed"), detail: describe(error) }));

  const rename = (): void =>
    change(async () => {
      const label = await ask.text({
        title: t("Rename {name}", { name: detail.label }),
        label: t("New name"),
        value: detail.label,
        help: t("The old name still finds it."),
        action: t("Rename"),
      });
      if (label === undefined || label === detail.label) return undefined;
      await app.termRename(term.vocab, term.id, label);
      return t("Renamed to {name}", { name: label });
    });

  const addAlias = (): void =>
    change(async () => {
      const surface = await ask.text({
        title: t("Another name for {name}", { name: detail.label }),
        label: t("Name"),
        help: t("Another spelling, script or nickname. Searching and scanning recognise it."),
        action: t("Add"),
      });
      if (surface === undefined) return undefined;
      await app.termAliasAdd(term.vocab, term.id, surface);
      return t("{name} is also {other}", { name: detail.label, other: surface });
    });

  const remove = (): void =>
    change(async () => {
      const sure = await ask.confirm({
        title: t("Delete {name}?", { name: detail.label }),
        body: t("The name goes, and every link to it. The objects that pointed at it stay."),
        action: t("Delete"),
        danger: true,
      });
      if (!sure) return undefined;
      await app.termForget(term.vocab, term.id);
      onTerm(undefined);
      return t("Deleted {name}", { name: detail.label });
    });

  return (
    <div>
      <PageHead
        title={detail.label}
        detail={
          <>
            {labelOf(term.vocab)} · {tn(held.objects.length, "1 object", "{n} objects")}
          </>
        }
      >
        {held.pointers.length > 0 && (
          <Button leadingVisual={FilterIcon} onClick={() => onShowInGrid(term)}>
            {t("Show in the grid")}
          </Button>
        )}
        <Button leadingVisual={PencilIcon} onClick={rename}>
          {t("Rename")}
        </Button>
        <Button leadingVisual={GitMergeIcon} onClick={() => setMerging(true)}>
          {t("Merge…")}
        </Button>
        <Button leadingVisual={TrashIcon} variant="danger" onClick={remove}>
          {t("Delete")}
        </Button>
      </PageHead>

      <div className="yk-term-aliases">
        <Text size="small" className="yk-muted">
          {t("Also called")}
        </Text>
        {detail.aliases.map((alias) => (
          <Token
            key={alias}
            text={alias}
            size="large"
            onRemove={() =>
              change(async () => {
                await app.termAliasRemove(term.vocab, alias);
                return t("{other} is no longer a name for {name}", { name: detail.label, other: alias });
              })
            }
          />
        ))}
        <Button size="small" variant="invisible" leadingVisual={PlusIcon} onClick={addAlias}>
          {t("Add a name")}
        </Button>
      </div>

      {held.objects.length === 0 && (
        <Text as="p" className="yk-muted">
          {t("Nothing points at it yet.")}
        </Text>
      )}
      <Stack gap="spacious">
        {byKind([...held.pointers], [...held.objects]).map((group) => (
          <section key={group.kind}>
            <Heading as="h2" className="yk-section-heading">
              {labelOf(`${group.kind} ${term.vocab}`)} <CounterLabel>{group.objects.length}</CounterLabel>
            </Heading>
            <CardGrid
              api={api}
              rows={group.objects}
              size="small"
              label={labelOf(`${group.kind} ${term.vocab}`)}
              onChoose={(row) => onSelect(row.id)}
            />
          </section>
        ))}
      </Stack>

      {merging && (
        <Dialog
          title={t("Merge {name} into…", { name: detail.label })}
          subtitle={t("Everything pointing at {name} will point at the one you choose, and {name} becomes another name for it.", {
            name: detail.label,
          })}
          width="medium"
          initialFocusRef={mergeInput}
          onClose={() => setMerging(false)}
        >
          <TermPicker
            inputRef={mergeInput}
            api={api}
            app={app}
            vocab={term.vocab}
            creates={false}
            without={new Set([term.id])}
            onPick={(into) => {
              setMerging(false);
              change(async () => {
                await app.termMerge(term.vocab, term.id, into.id);
                onTerm({ vocab: term.vocab, id: into.id });
                return t("Merged {name} into {other}", { name: detail.label, other: into.label });
              });
            }}
          />
          <Text as="p" size="small" className="yk-muted">
            {t("Pick the {what} to keep.", { what })}
          </Text>
        </Dialog>
      )}
    </div>
  );
}
