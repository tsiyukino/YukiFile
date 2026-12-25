/**
 * Changing many objects at once: the bar that appears while cards are
 * selected, and the two questions it asks.
 *
 * What can be set comes from the plugins, as the sidebar's groups do: each
 * field a plugin filters by can be set on everything selected, and each
 * vocabulary can be added to or taken from it. "These twelve are Hair" and
 * "these thirty fit Manuka" are the two sentences a person sorting a library
 * says most, and each is one command here (`bridge::bulk`), all or nothing.
 */

import { ActionList, Button, Dialog, FormControl, Select, Stack, Text, TextInput } from "@primer/react";
import { PlusIcon, XIcon } from "@primer/octicons-react";
import { InlineMessage } from "@primer/react/experimental";
import { useEffect, useRef, useState } from "react";

import { label, t, tn, word } from "../i18n/index.js";
import type { Api, AppApi, Bulk, ObjectId } from "../plugin-host/commands.js";
import type { Manifest } from "../plugin-host/types.js";
import type { Command, Report } from "./command.js";
import { kindsFor } from "./links.js";
import { CommandMenu } from "./Menu.js";
import { describe } from "./problem.js";
import { TermPicker } from "./TermPicker.js";

/** What the bar asks about. */
type Asking =
  | { readonly kind: "field"; readonly field: string }
  | { readonly kind: "term"; readonly vocab: string; readonly removing: boolean };

export interface SelectionBarProps {
  readonly api: Api;
  readonly app: AppApi;
  readonly selected: ReadonlySet<ObjectId>;
  /** Fields and vocabularies the plugins offer. */
  readonly detail: { readonly fields: readonly string[]; readonly vocabularies: readonly string[] };
  /** Where the kinds of link into each vocabulary come from. */
  readonly plugins: readonly Manifest[];
  /** What else can be done to the lot: moving their files, letting go of them. */
  readonly commands?: readonly Command[];
  readonly onClear: () => void;
  /** A change was made: report it, re-read, and let go of the selection. */
  readonly onDone: (report: Report) => void;
}

export function SelectionBar({
  api,
  app,
  selected,
  detail,
  plugins,
  commands = [],
  onClear,
  onDone,
}: SelectionBarProps): React.JSX.Element {
  const [asking, setAsking] = useState<Asking | undefined>(undefined);
  const ids = [...selected];
  const count = selected.size;

  return (
    <>
      <div className="yk-selection-bar" role="toolbar" aria-label={t("Change what is selected")}>
        <Text weight="semibold">
          {t("{n} selected", { n: count })}
        </Text>
        <div className="yk-selection-actions">
          {detail.fields.map((field) => (
            <Button key={field} size="small" onClick={() => setAsking({ kind: "field", field })}>
              {t("Set {what}…", { what: word(field) })}
            </Button>
          ))}
          {detail.vocabularies.map((vocab) => (
            <Button
              key={`add:${vocab}`}
              size="small"
              leadingVisual={PlusIcon}
              onClick={() => setAsking({ kind: "term", vocab, removing: false })}
            >
              {t("Add {what}…", { what: word(vocab) })}
            </Button>
          ))}
          {detail.vocabularies.map((vocab) => (
            <Button
              key={`remove:${vocab}`}
              size="small"
              variant="invisible"
              onClick={() => setAsking({ kind: "term", vocab, removing: true })}
            >
              {t("Remove {what}…", { what: word(vocab) })}
            </Button>
          ))}
          {commands.length > 0 && <CommandMenu commands={commands} size="small">{t("Files")}</CommandMenu>}
        </div>
        <Button size="small" variant="invisible" leadingVisual={XIcon} onClick={onClear}>
          {t("Clear selection")}
        </Button>
      </div>

      {asking?.kind === "field" && (
        <FieldDialog
          api={api}
          app={app}
          ids={ids}
          field={asking.field}
          onClose={() => setAsking(undefined)}
          onDone={(report) => {
            setAsking(undefined);
            onDone(report);
          }}
        />
      )}
      {asking?.kind === "term" && (
        <TermDialog
          api={api}
          app={app}
          ids={ids}
          vocab={asking.vocab}
          kinds={kindsFor(plugins, asking.vocab)}
          removing={asking.removing}
          onClose={() => setAsking(undefined)}
          onDone={(report) => {
            setAsking(undefined);
            onDone(report);
          }}
        />
      )}
    </>
  );
}

/** How a bulk change reads in a banner. */
export function saidOf(what: string, bulk: Bulk): string {
  if (bulk.changed === 0) return t("Nothing to change: all {n} were already so", { n: bulk.unchanged });
  const said = tn(bulk.changed, "{what} on 1 object", "{what} on {n} objects", { what });
  return bulk.unchanged > 0 ? `${said}${t(", ")}${t("{n} already so", { n: bulk.unchanged })}` : said;
}

interface DialogProps {
  readonly api: Api;
  readonly app: AppApi;
  readonly ids: readonly ObjectId[];
  readonly onClose: () => void;
  readonly onDone: (report: Report) => void;
}

/** Set one field on everything selected, from the values already in use or a new one. */
function FieldDialog({ api, app, ids, field, onClose, onDone }: DialogProps & { readonly field: string }): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [known, setKnown] = useState<string[]>([]);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const what = word(field);

  useEffect(() => {
    api
      .objectFacets({}, [field], [])
      .then((facets) =>
        setKnown(
          (facets.fields[0]?.values ?? []).flatMap((entry) => (entry.value === null ? [] : [entry.value])),
        ),
      )
      .catch(() => setKnown([]));
  }, [api, field]);

  const write = (next: string): void => {
    setWorking(true);
    setProblem(undefined);
    app
      .objectsFieldSet(ids, field, next)
      .then((bulk) =>
        onDone({
          tone: "success",
          title: saidOf(
            next === "" ? t("{field} cleared", { field: label(field) }) : t("{field} set to {value}", { field: label(field), value: next }),
            bulk,
          ),
          undo: bulk.changed > 0 ? "objects.field.set" : undefined,
        }),
      )
      .catch((error: unknown) => {
        setProblem(describe(error));
        setWorking(false);
      });
  };

  const needle = value.trim().toLowerCase();
  const offered = known.filter((entry) => needle === "" || entry.toLowerCase().includes(needle)).slice(0, 12);

  return (
    <Dialog
      title={t("Set {what} on {n} selected", { what, n: ids.length })}
      onClose={onClose}
      initialFocusRef={input}
      width="medium"
      footerButtons={[
        { buttonType: "danger", content: t("Clear {what}", { what }), onClick: () => write(""), disabled: working },
        { buttonType: "default", content: t("Cancel"), onClick: onClose },
        { buttonType: "primary", content: t("Set"), onClick: () => write(value.trim()), disabled: working || value.trim() === "" },
      ]}
    >
      <Stack gap="condensed">
        <FormControl>
          <FormControl.Label>{label(field)}</FormControl.Label>
          <TextInput
            block
            ref={input}
            value={value}
            placeholder={t("A value in use, or a new one")}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && value.trim() !== "") write(value.trim());
            }}
          />
        </FormControl>
        {offered.length > 0 && (
          <ActionList aria-label={t("Values in use")} variant="inset">
            {offered.map((entry) => (
              <ActionList.Item key={entry} onSelect={() => setValue(entry)} active={entry === value}>
                {entry}
              </ActionList.Item>
            ))}
          </ActionList>
        )}
        {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      </Stack>
    </Dialog>
  );
}

/** Point everything selected at a term, or stop pointing at it. */
function TermDialog({
  api,
  app,
  ids,
  vocab,
  kinds,
  removing,
  onClose,
  onDone,
}: DialogProps & {
  readonly vocab: string;
  /** What the link may be, the usual one first. */
  readonly kinds: readonly string[];
  readonly removing: boolean;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<{ readonly id: string; readonly label: string } | undefined>(undefined);
  const [kind, setKind] = useState(kinds[0] ?? "");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const what = word(vocab);

  const apply = (): void => {
    if (!chosen) return;
    setWorking(true);
    setProblem(undefined);
    const target = { target: "term", vocab, term: chosen.id } as const;
    const link = `${label(`${kind} ${vocab}`)}: ${chosen.label}`;
    (removing ? app.objectsEdgeRemove(ids, kind, target) : app.objectsEdgeAdd(ids, kind, target))
      .then((bulk) =>
        onDone({
          tone: "success",
          title: saidOf(removing ? t("{link} removed", { link }) : t("{link} added", { link }), bulk),
          undo: bulk.changed > 0 ? "objects.edge." : undefined,
        }),
      )
      .catch((error: unknown) => {
        setProblem(describe(error));
        setWorking(false);
      });
  };

  const verb = removing ? t("Remove") : t("Add");
  return (
    <Dialog
      title={
        removing
          ? t("Remove {what} from {n} selected", { what, n: ids.length })
          : t("Add {what} to {n} selected", { what, n: ids.length })
      }
      onClose={onClose}
      initialFocusRef={input}
      width="medium"
      footerButtons={[
        { buttonType: "default", content: t("Cancel"), onClick: onClose },
        {
          buttonType: removing ? "danger" : "primary",
          content: chosen ? `${verb} ${chosen.label}` : verb,
          onClick: apply,
          disabled: working || !chosen,
        },
      ]}
    >
      <Stack gap="condensed">
        <TermPicker inputRef={input} api={api} app={app} vocab={vocab} chosen={chosen?.id} creates={!removing} onPick={setChosen} />
        {kinds.length > 1 && (
          <FormControl>
            <FormControl.Label>{t("Kind of link")}</FormControl.Label>
            <Select value={kind} onChange={(event) => setKind(event.target.value)}>
              {kinds.map((option) => (
                <Select.Option key={option} value={option}>
                  {label(`${option} ${vocab}`)}
                </Select.Option>
              ))}
            </Select>
          </FormControl>
        )}
        {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      </Stack>
    </Dialog>
  );
}
