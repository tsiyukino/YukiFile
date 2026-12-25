/**
 * The Unity projects, and what of the library is in each.
 *
 * Two questions bring a person here. "What did I put in this project", months
 * later; and "what did I buy and never use", which needs every project read
 * and so is answered last.
 *
 * What was found last time is shown at once, and each project is looked at
 * again after, one by one: the first look at a large one takes a while.
 */

import { CircleSlashIcon, ContainerIcon } from "@primer/octicons-react";
import { useEffect, useState } from "react";

import { dateOf, label, t, tn } from "../../src/i18n/index.js";
import type { Api, ObjectId, UnityProject } from "../../src/plugin-host/commands.js";
import type { ViewProps } from "../../src/plugin-host/panel.js";
import { ui } from "../../src/ui/kit.js";
import { describe as problemIn } from "../../src/ui/problem.js";
import { Shelf, Shelves, summariesOf, useRead } from "./parts.js";
import { askProject, projectsOf, type Share, type Stocked, stockOf } from "./projects.js";
import { money, pricedFrom, total } from "./spending.js";

const { Blankslate, Button, CardGrid, InlineMessage, PageHead, Spinner } = ui;

/** The row that is not a project: what none of them has. */
const NONE = "";

type Shares = ReadonlyMap<ObjectId, Share>;

interface Found {
  readonly projects: readonly UnityProject[] | undefined;
  readonly stock: readonly Stocked[];
  /** What each project looked at so far has. */
  readonly has: ReadonlyMap<string, Shares>;
  /** Projects not looked at yet in this visit. */
  readonly left: number;
  readonly reading: string | undefined;
  readonly problem: string | undefined;
}

const NOTHING_YET: Found = { projects: undefined, stock: [], has: new Map(), left: 0, reading: undefined, problem: undefined };

function useProjects(api: Api, generation: number, turn: number): Found {
  const [found, setFound] = useState<Found>(NOTHING_YET);
  useEffect(() => {
    let live = true;
    const put = (next: Partial<Found>): void => {
      if (live) setFound((held) => ({ ...held, ...next }));
    };
    const learn = (project: string, shares: Shares): void => {
      if (live) setFound((held) => ({ ...held, has: new Map([...held.has, [project, shares]]) }));
    };
    const read = async (): Promise<void> => {
      const projects = await projectsOf(api);
      put({ projects, left: projects.length });
      if (projects.length === 0) return;
      const stock = await stockOf(api);
      put({ stock });
      for (const { key } of projects) {
        const known = await askProject(api, key, stock, "known");
        if (known) learn(key, known);
      }
      for (const [done, { key, name }] of projects.entries()) {
        if (!live) return;
        const say = (n: number, of: number): void =>
          put({ reading: of > 0 && n < of ? t("Looking in {name}: {n} of {of} packages", { name, n, of }) : t("Looking in {name}", { name }) });
        say(0, 0);
        const shares = await askProject(api, key, stock, turn > 0 ? "again" : "changed", say);
        if (shares) learn(key, shares);
        put({ left: projects.length - done - 1 });
      }
      put({ reading: undefined });
    };
    read().catch((error: unknown) => put({ problem: problemIn(error), reading: undefined }));
    return () => {
      live = false;
    };
  }, [api, generation, turn]);
  return found;
}

export default function Projects({ api, generation, onOpen }: ViewProps): React.JSX.Element {
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [turn, setTurn] = useState(0);
  const { projects, stock, has, left, reading, problem } = useProjects(api, generation, turn);

  if (problem) return <InlineMessage variant="critical">{problem}</InlineMessage>;
  if (!projects) return <Spinner aria-label={t("Looking for Unity projects")} />;
  if (projects.length === 0) return <NoProjects />;

  // An empty project is a poor page to open on when another has something.
  const current = chosen ?? (projects.find(({ key }) => has.get(key)?.size) ?? projects[0])?.key ?? NONE;
  const project = projects.find(({ key }) => key === current);
  const used = new Set([...has.values()].flatMap((shares) => [...shares.keys()]));
  const unused = stock.filter(({ id }) => !used.has(id)).map(({ id }) => id);

  return (
    <div>
      <PageHead title={label("projects")} detail={reading ?? t("What each Unity project has of this library.")}>
        <Button disabled={reading !== undefined} onClick={() => setTurn((n) => n + 1)}>
          {t("Look again")}
        </Button>
      </PageHead>
      <ul className="vrc-projects" aria-label={label("projects")}>
        {projects.map(({ key, name, version, at }) => (
          <Tab
            key={key}
            icon={<ContainerIcon size={16} />}
            name={name}
            detail={[version, at === null ? undefined : dateOf(at)].filter(Boolean).join(" · ")}
            count={has.get(key)?.size}
            pressed={key === current}
            onPress={() => setChosen(key)}
          />
        ))}
        <Tab
          icon={<CircleSlashIcon size={16} />}
          name={t("In no project")}
          detail={left > 0 ? tn(left, "{n} project left to look in", "{n} projects left to look in") : t("Here, and never imported")}
          count={left > 0 ? undefined : unused.length}
          pressed={current === NONE}
          onPress={() => setChosen(NONE)}
        />
      </ul>
      {project ? (
        <InProject key={project.key} api={api} generation={generation} project={project} shares={has.get(project.key)} onOpen={onOpen} />
      ) : (
        <Unused api={api} generation={generation} ids={unused} sure={left === 0} onOpen={onOpen} />
      )}
    </div>
  );
}

function Tab({
  icon,
  name,
  detail,
  count,
  pressed,
  onPress,
}: {
  readonly icon: React.ReactNode;
  readonly name: string;
  readonly detail: string;
  readonly count: number | undefined;
  readonly pressed: boolean;
  readonly onPress: () => void;
}): React.JSX.Element {
  return (
    <li>
      <button type="button" aria-pressed={pressed} onClick={onPress}>
        {icon}
        <span className="vrc-project-name">
          <strong>{name}</strong>
          <span className="vrc-quiet">{detail}</span>
        </span>
        <span className="vrc-quiet">{count ?? "…"}</span>
      </button>
    </li>
  );
}

function InProject({
  api,
  generation,
  project,
  shares,
  onOpen,
}: Pick<ViewProps, "api" | "generation" | "onOpen"> & {
  readonly project: UnityProject;
  readonly shares: Shares | undefined;
}): React.JSX.Element {
  const of = (wanted: Share): ObjectId[] => [...(shares ?? [])].flatMap(([id, share]) => (share === wanted ? [id] : []));
  const { value, problem } = useRead(
    async () => shares && { whole: await summariesOf(api, of("whole")), part: await summariesOf(api, of("part")) },
    [api, generation, shares],
  );
  if (problem) return <InlineMessage variant="critical">{problem}</InlineMessage>;
  if (!value) return <Spinner aria-label={t("Looking in {name}", { name: project.name })} />;
  return (
    <section aria-label={project.name}>
      {value.whole.length + value.part.length === 0 && <p className="vrc-quiet">{t("Nothing of this library is in it.")}</p>}
      <Shelves api={api} rows={value.whole} onChoose={(row) => onOpen(row.id)} />
      {value.part.length > 0 && (
        <Shelf name={t("Only partly there: another version, or not all of it was imported")} count={value.part.length}>
          <CardGrid api={api} rows={value.part} size="small" onChoose={(row) => onOpen(row.id)} />
        </Shelf>
      )}
    </section>
  );
}

function Unused({
  api,
  generation,
  ids,
  sure,
  onOpen,
}: Pick<ViewProps, "api" | "generation" | "onOpen"> & {
  readonly ids: readonly ObjectId[];
  /** Every project was looked in. */
  readonly sure: boolean;
}): React.JSX.Element {
  const { value, problem } = useRead(
    async () => (sure ? summariesOf(api, ids) : undefined),
    [api, generation, sure, ids.join()],
  );
  const cost = useRead(async () => (sure ? total((await api.objectSummaries(ids, ["price"], [])).map(pricedFrom)) : 0), [
    api,
    generation,
    sure,
    ids.join(),
  ]);
  if (problem) return <InlineMessage variant="critical">{problem}</InlineMessage>;
  if (!value) return <Spinner aria-label={t("Looking for Unity projects")} />;
  if (value.length === 0) return <p className="vrc-quiet">{t("Everything with a package in it was imported somewhere.")}</p>;
  return (
    <section aria-label={t("In no project")}>
      {cost.value !== undefined && cost.value > 0 && (
        <p className="vrc-quiet">{t("{cost} of things, at the price each shows.", { cost: money(cost.value) })}</p>
      )}
      <Shelves api={api} rows={value} onChoose={(row) => onOpen(row.id)} />
    </section>
  );
}

function NoProjects(): React.JSX.Element {
  return (
    <Blankslate>
      <Blankslate.Visual>
        <ContainerIcon size={24} />
      </Blankslate.Visual>
      <Blankslate.Heading>{t("No Unity projects found")}</Blankslate.Heading>
      <Blankslate.Description>
        {t(
          "The ones Unity Hub lists are found by themselves. For any others, choose the folder they are in under Settings, Plugins, VRChat assets.",
        )}
      </Blankslate.Description>
    </Blankslate>
  );
}
