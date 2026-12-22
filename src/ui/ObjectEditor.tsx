/**
 * The parts of an object the rest of its page does not draw: what kinds of
 * thing it is, which other objects it is linked to, and where it sits.
 *
 * Each section is a list with a way to take a row away and one small form to
 * add one, and each write goes through one command and then asks the page to
 * re-read the object. Nothing here predicts what the core will do; it asks.
 *
 * Links to names -- avatars, tags -- are on the page itself, in `TermLinks`.
 */

import { Button, FormControl, Heading, IconButton, Select, Stack, Text, TextInput } from "@primer/react";
import { InlineMessage } from "@primer/react/experimental";
import { TrashIcon } from "@primer/octicons-react";
import { useEffect, useState } from "react";

import { label, t, tn } from "../i18n/index.js";
import type { Api, AppApi, Edge, FlatObject, Summary } from "../plugin-host/commands.js";
import type { Manifest } from "../plugin-host/types.js";
import { addableProperties, objectTargets, removableProperties } from "./edit.js";
import { CONTAINS, OBJECT_LINKS } from "./links.js";
import { ObjectPicker } from "./ObjectPicker.js";
import { describe } from "./problem.js";

export interface ObjectEditorProps {
  readonly api: Api;
  readonly app: AppApi;
  readonly object: FlatObject;
  readonly plugins: readonly Manifest[];
  /** The object changed; whoever owns it should re-read it. */
  readonly onChanged: () => void;
}

export function ObjectEditor({ api, app, object, plugins, onChanged }: ObjectEditorProps): React.JSX.Element {
  return (
    <Stack gap="spacious">
      <Properties app={app} object={object} plugins={plugins} onChanged={onChanged} />
      <Links api={api} app={app} object={object} onChanged={onChanged} />
      <Locations app={app} object={object} onChanged={onChanged} />
    </Stack>
  );
}

/** Run one write, say what went wrong, and re-read on success. */
function useWrite(onChanged: () => void): {
  working: boolean;
  problem: string | undefined;
  run: (work: () => Promise<unknown>) => void;
} {
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const run = (work: () => Promise<unknown>): void => {
    setWorking(true);
    setProblem(undefined);
    work()
      .then(onChanged)
      .catch((error: unknown) => setProblem(describe(error)))
      .finally(() => setWorking(false));
  };
  return { working, problem, run };
}

/** One thing in a section, with the way to take it away. */
function Row({
  children,
  remove,
  onRemove,
}: {
  readonly children: React.ReactNode;
  /** What the button does, for a screen reader: "Remove paper". */
  readonly remove: string;
  readonly onRemove: () => void;
}): React.JSX.Element {
  return (
    <li className="yk-edit-row">
      <span className="yk-edit-row-text">{children}</span>
      <IconButton icon={TrashIcon} size="small" variant="invisible" aria-label={remove} onClick={onRemove} />
    </li>
  );
}

// --- what it is --------------------------------------------------------

function Properties({ app, object, plugins, onChanged }: Omit<ObjectEditorProps, "api">): React.JSX.Element | null {
  const { working, problem, run } = useWrite(onChanged);
  const removable = removableProperties(object, plugins);
  const addable = addableProperties(object, plugins);
  const [picked, setPicked] = useState("");

  // No semantic property installed means nothing to say here. The regions
  // above already show the factual ones.
  if (removable.length === 0 && addable.length === 0) return null;

  const choice = picked || addable[0] || "";

  return (
    <Stack gap="condensed">
      <Heading as="h3" variant="small">
        {t("What it is")}
      </Heading>
      <ul className="yk-edit-rows">
        {removable.map((property) => (
          <Row
            key={property}
            remove={t("Remove {what}", { what: label(property) })}
            onRemove={() => run(() => app.objectPropertyRemove(object.id, property))}
          >
            {label(property)}
          </Row>
        ))}
      </ul>
      {addable.length > 0 && (
        <Stack direction="horizontal" gap="condensed" align="end">
          <FormControl>
            <FormControl.Label>{t("It is also")}</FormControl.Label>
            <Select value={choice} onChange={(event) => setPicked(event.target.value)}>
              {addable.map((property) => (
                <Select.Option key={property} value={property}>
                  {label(property)}
                </Select.Option>
              ))}
            </Select>
          </FormControl>
          <Button disabled={working || choice === ""} onClick={() => run(() => app.objectPropertyAdd(object.id, choice))}>
            {t("Add")}
          </Button>
        </Stack>
      )}
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
    </Stack>
  );
}

// --- what it is linked to ----------------------------------------------

type ObjectEdge = Extract<Edge, { target: "object" }>;

function Links({ api, app, object, onChanged }: Omit<ObjectEditorProps, "plugins">): React.JSX.Element {
  const { problem, run } = useWrite(onChanged);
  const [edges, setEdges] = useState<readonly ObjectEdge[]>([]);
  const [names, setNames] = useState<ReadonlyMap<string, Summary>>(new Map());
  const [reading, setReading] = useState<string | undefined>(undefined);
  const [kind, setKind] = useState(OBJECT_LINKS.find((offered) => offered !== CONTAINS) ?? CONTAINS);

  useEffect(() => {
    let live = true;
    const read = async (): Promise<void> => {
      const found = await api.objectEdges(object.id);
      const targets = objectTargets(found.filter((edge) => edge.kind !== CONTAINS));
      const named = targets.length > 0 ? await api.objectSummaries(targets) : [];
      if (!live) return;
      setEdges(found.filter((edge): edge is ObjectEdge => edge.target === "object"));
      setNames(new Map(named.map((row) => [row.id, row])));
      setReading(undefined);
    };
    read().catch((error: unknown) => {
      if (live) setReading(describe(error));
    });
    return () => {
      live = false;
    };
    // The object's identity changes on every re-read, which is when its
    // links may have.
  }, [api, object]);

  // What a grouping holds is the grid's to draw: a count here, not forty rows.
  const held = edges.filter((edge) => edge.kind === CONTAINS).length;
  const shown = edges.filter((edge) => edge.kind !== CONTAINS);

  return (
    <Stack gap="condensed">
      <Heading as="h3" variant="small">
        {t("Linked objects")}
      </Heading>
      {reading && <InlineMessage variant="warning">{reading}</InlineMessage>}
      {held > 0 && <Text size="small">{tn(held, "Holds 1 object, shown in the library", "Holds {n} objects, shown in the library")}</Text>}
      {shown.length > 0 && (
        <ul className="yk-edit-rows">
          {shown.map((edge) => {
            const name = names.get(edge.id)?.name ?? t("Untitled");
            return (
              <Row
                key={`${edge.kind}:${edge.id}`}
                remove={t("Remove {what}", { what: `${label(edge.kind)} ${name}` })}
                onRemove={() => run(() => app.objectEdgeRemove(object.id, edge.kind, edge))}
              >
                <span className="yk-muted">{label(edge.kind)}</span> {name}
              </Row>
            );
          })}
        </ul>
      )}
      <Stack direction="horizontal" gap="condensed" align="start" wrap="wrap">
        <Select aria-label={t("Kind of link")} value={kind} onChange={(event) => setKind(event.target.value)}>
          {OBJECT_LINKS.map((offered) => (
            <Select.Option key={offered} value={offered}>
              {label(offered)}
            </Select.Option>
          ))}
        </Select>
        <div className="yk-grow">
          <ObjectPicker
            api={api}
            without={new Set([object.id])}
            onPick={(row) => run(() => app.objectEdgeAdd(object.id, kind, { target: "object", id: row.id }))}
          />
        </div>
      </Stack>
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
    </Stack>
  );
}

// --- where it sits -----------------------------------------------------

function Locations({ app, object, onChanged }: Pick<ObjectEditorProps, "app" | "object" | "onChanged">): React.JSX.Element {
  const { working, problem, run } = useWrite(onChanged);
  const [path, setPath] = useState("");
  const [kind, setKind] = useState<"file" | "folder">("file");

  return (
    <Stack gap="condensed">
      <Heading as="h3" variant="small">
        {t("Where it is")}
      </Heading>
      {object.locations.length === 0 && <Text size="small">{t("Nowhere on disk: it only groups others.")}</Text>}
      <ul className="yk-edit-rows">
        {object.locations.map((location) => (
          <Row
            key={location.path}
            remove={t("Remove {what}", { what: location.path })}
            onRemove={() => run(() => app.objectPathRemove(object.id, location.path))}
          >
            <span className="yk-mono">
              {location.path}
              {location.kind === "folder" ? "/" : ""}
            </span>
          </Row>
        ))}
      </ul>
      <Stack direction="horizontal" gap="condensed" align="end" wrap="wrap">
        <FormControl>
          <FormControl.Label>{t("Also at")}</FormControl.Label>
          <TextInput value={path} placeholder="Clothing/outfit.zip" onChange={(event) => setPath(event.target.value)} />
        </FormControl>
        <FormControl>
          <FormControl.Label>{t("Which is a")}</FormControl.Label>
          <Select value={kind} onChange={(event) => setKind(event.target.value as "file" | "folder")}>
            <Select.Option value="file">{t("file")}</Select.Option>
            <Select.Option value="folder">{t("folder")}</Select.Option>
          </Select>
        </FormControl>
        <Button
          disabled={working || path.trim() === ""}
          onClick={() =>
            run(async () => {
              await app.objectPathAdd(object.id, { path: path.trim(), kind });
              setPath("");
            })
          }
        >
          {t("Add location")}
        </Button>
      </Stack>
      <Text size="small" className="yk-muted">
        {t("Relative to the library root. It has to be there already.")}
      </Text>
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
    </Stack>
  );
}
