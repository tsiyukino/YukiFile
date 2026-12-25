/**
 * Looks on the wardrobe page: making one, and putting one together in Unity.
 *
 * A look opened is a list to work down: the package for this avatar of each
 * thing in it, a button that hands it to Unity, and a tick once the project
 * has it. The ticks are looked at again whenever the window is come back to,
 * which is right after Unity took the last one in.
 */

import { CheckCircleFillIcon, CircleIcon, PackageIcon } from "@primer/octicons-react";
import { useEffect, useState } from "react";

import { t, tn } from "../../src/i18n/index.js";
import type { Api, Imported, ObjectId, Summary } from "../../src/plugin-host/commands.js";
import type { ViewProps } from "../../src/plugin-host/panel.js";
import { ui } from "../../src/ui/kit.js";
import { describe as problemIn } from "../../src/ui/problem.js";
import { keepLook, type Look, LOOKS, packageFor } from "./looks.js";
import { type PackageRow, packagesOf } from "./packages.js";
import { Shelf, summariesOf, useRead } from "./parts.js";
import { asked, projectsOf, shareOf } from "./projects.js";
import type { Slot } from "./wardrobe.js";

const { Button, InlineMessage, Picture, Select, Spinner, TextInput } = ui;

export interface LookMakerProps {
  readonly api: Api;
  /** What was picked, off the shelves. */
  readonly items: readonly Summary[];
  readonly base: ObjectId | undefined;
  /** The looks there are, for a name to start from. */
  readonly taken: readonly Look[];
  readonly onClear: () => void;
  readonly onDone: () => void;
}

/** What was picked, waiting for a name. */
export function LookMaker({ api, items, base, taken, onClear, onDone }: LookMakerProps): React.JSX.Element {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const usual = t("Look {n}", { n: taken.length + 1 });

  const keep = (): void => {
    if (busy) return;
    setBusy(true);
    keepLook(api, typed.trim() || usual, items, base)
      .then(onDone)
      .catch((error: unknown) => {
        setProblem(problemIn(error));
        setBusy(false);
      });
  };
  return (
    <div className="vrc-maker" role="group" aria-label={t("A new look")}>
      <span className="vrc-maker-faces">
        {items.slice(0, 6).map((item) => (
          <span key={item.id} className="vrc-thumb" title={item.name ?? undefined}>
            <Picture api={api} path={item.cover}>
              <PackageIcon size={16} />
            </Picture>
          </span>
        ))}
      </span>
      <span>{tn(items.length, "{n} thing", "{n} things")}</span>
      <TextInput
        aria-label={t("What to call the look")}
        placeholder={usual}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) keep();
        }}
      />
      <Button variant="primary" loading={busy} onClick={keep}>
        {t("Keep as a look")}
      </Button>
      <Button variant="invisible" onClick={onClear}>
        {t("Never mind")}
      </Button>
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
    </div>
  );
}

export interface LooksProps extends Pick<ViewProps, "api" | "press" | "generation" | "onOpen" | "onShow"> {
  readonly looks: readonly Look[];
  readonly slot: Slot;
}

export function Looks({ looks, ...rest }: LooksProps): React.JSX.Element {
  const { api, generation } = rest;
  const [open, setOpen] = useState<string | undefined>(undefined);
  const { value } = useRead(async () => {
    const rows = await summariesOf(api, [...new Set(looks.flatMap((look) => look.items))]);
    return new Map(rows.map((row) => [row.id, row]));
  }, [api, generation, looks.map((look) => look.id).join()]);
  const shown = looks.find((look) => look.id === open);

  return (
    <Shelf name={t("Looks")} count={looks.length}>
      <ul className="vrc-looks">
        {looks.map((look) => (
          <li key={look.id}>
            <button type="button" aria-expanded={look.id === open} onClick={() => setOpen(look.id === open ? undefined : look.id)}>
              <span className="vrc-collage">
                {look.items.slice(0, 4).map((item) => (
                  <Picture key={item} api={api} path={value?.get(item)?.cover}>
                    <span />
                  </Picture>
                ))}
              </span>
              <strong>{look.label}</strong>
              <span className="vrc-quiet">{tn(look.items.length, "{n} thing", "{n} things")}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown && value && <LookSheet key={shown.id} look={shown} rows={value} {...rest} />}
    </Shelf>
  );
}

/** The project last worked in, for the next look opened while the window is. */
let working: string | undefined;

interface Part {
  readonly row: Summary;
  /** What to import for this avatar. Nothing for a texture, or a zip that will not open. */
  readonly pack: PackageRow | undefined;
}

function LookSheet({
  api,
  press,
  look,
  rows,
  slot,
  onOpen,
  onShow,
}: Omit<LooksProps, "looks" | "generation"> & {
  readonly look: Look;
  readonly rows: ReadonlyMap<ObjectId, Summary>;
}): React.JSX.Element {
  const [chosen, setChosen] = useState(working);
  const [has, setHas] = useState<readonly (Imported | null)[] | undefined>(undefined);
  const [visit, setVisit] = useState(0);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const { value: projects } = useRead(() => projectsOf(api), [api]);
  const { value: parts } = useRead(
    () =>
      Promise.all(
        // The avatar first: everything else is put on it.
        [...look.items]
          .sort((a, b) => Number(b === slot.base) - Number(a === slot.base))
          .flatMap((id) => rows.get(id) ?? [])
          .map(async (row): Promise<Part> => {
            const { rows: packs } = await packagesOf(api, await api.objectFlat(row.id));
            return { row, pack: packageFor(packs, slot.id) };
          }),
      ),
    [api, look, rows],
  );
  const project = projects?.some(({ key }) => key === chosen) ? chosen : projects?.[0]?.key;

  useEffect(() => {
    const back = (): void => setVisit((n) => n + 1);
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, []);
  useEffect(() => {
    if (!project || !parts) return;
    let live = true;
    api
      .unityImported(project, asked(parts.flatMap(({ pack }) => pack?.file ?? [])), "changed")
      .then((answers) => {
        if (live) setHas(answers ?? undefined);
      })
      .catch((error: unknown) => {
        if (live) setProblem(problemIn(error));
      });
    return () => {
      live = false;
    };
  }, [api, project, parts, visit]);

  if (!parts) return <Spinner aria-label={t("Looking for Unity packages")} />;
  const packed = parts.filter((part) => part.pack);
  const done = (part: Part): boolean => shareOf(has?.[packed.indexOf(part)] ?? null) === "whole";
  const hand = (pack: PackageRow): void =>
    void press((lent) => lent.fileOpen(pack.file.path, pack.file.member ?? null)).catch((error: unknown) => setProblem(problemIn(error)));

  return (
    <section className="vrc-sheet" aria-label={look.label}>
      <header>
        <strong>{look.label}</strong>
        {project !== undefined && projects && (
          <label className="vrc-quiet">
            {t("In project")}{" "}
            <Select
              size="small"
              value={project}
              onChange={(event) => {
                setHas(undefined);
                working = event.target.value;
                setChosen(working);
              }}
            >
              {projects.map(({ key, name }) => (
                <Select.Option key={key} value={key}>
                  {name}
                </Select.Option>
              ))}
            </Select>
          </label>
        )}
        {has && (
          <span className="vrc-quiet">
            {t("{n} of {of} imported", { n: packed.filter(done).length, of: packed.length })}
          </span>
        )}
        <Button size="small" variant="invisible" onClick={() => onShow({ terms: [{ vocab: LOOKS, term: look.id }] })}>
          {t("Show in the library")}
        </Button>
      </header>
      <ul className="vrc-package-list">
        {parts.map((part) => (
          <li key={part.row.id}>
            {done(part) ? (
              <CheckCircleFillIcon className="vrc-done" aria-label={t("Imported")} />
            ) : (
              <CircleIcon aria-label={t("Not imported")} />
            )}
            <span className="vrc-thumb">
              <Picture api={api} path={part.row.cover}>
                <PackageIcon size={16} />
              </Picture>
            </span>
            <span className="vrc-package-name">
              <button type="button" className="yk-link" onClick={() => onOpen(part.row.id)}>
                {part.row.name}
              </button>
              <span className="vrc-quiet"> {part.pack ? part.pack.name : t("No Unity package inside.")}</span>
            </span>
            {part.pack && (
              <Button
                size="small"
                onClick={() => part.pack && hand(part.pack)}
                aria-label={t("Import {name} into Unity", { name: part.pack.name })}
              >
                {done(part) ? t("Import again") : t("Import into Unity")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
    </section>
  );
}
