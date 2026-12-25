/**
 * What an asset is for: getting it into Unity.
 *
 * What it is, who made it and what it fits are on the page above already.
 * This lists the packages inside, loose or still zipped, and hands one to the
 * system to open. Unity takes it from there, into whichever project is open,
 * with its own window asking what to import; nothing here writes to a project.
 *
 * Which projects have a package already is said beside it. A project nobody
 * looked in yet is only read when asked, since that takes a while and this
 * page is opened in passing.
 */

import { PackageIcon } from "@primer/octicons-react";
import { useEffect, useState } from "react";

import { t, tn } from "../../src/i18n/index.js";
import type { Api } from "../../src/plugin-host/commands.js";
import type { PanelProps } from "../../src/plugin-host/panel.js";
import { ui } from "../../src/ui/kit.js";
import { describe as problemIn } from "../../src/ui/problem.js";
import { sizeSuffix } from "../../src/ui/words.js";
import { type PackageRow, packagesOf } from "./packages.js";
import { asked, projectsOf, shareOf, type Share } from "./projects.js";
import "./vrchat.css";

const { Button, InlineMessage, Label, Spinner, Text } = ui;

/** How many packages are listed before the rest are asked for. */
const SHOWN = 8;

type State = Awaited<ReturnType<typeof packagesOf>> | { readonly problem: string };

/** One project that has a package, or some of it. */
interface In {
  readonly project: string;
  readonly share: Share;
}

interface Whereabouts {
  /** For each row, the projects it is in. */
  readonly rows: readonly (readonly In[])[];
  /** Projects nobody looked in yet. */
  readonly unread: number;
}

/** Which projects have each package. Looks only where somebody looked before, unless `all`. */
async function whereabouts(api: Api, rows: readonly PackageRow[], all: boolean): Promise<Whereabouts> {
  const packages = asked(rows.map((row) => row.file));
  const found: In[][] = rows.map(() => []);
  let unread = 0;
  for (const { key, name } of await projectsOf(api)) {
    const known = all || (await api.unityImported(key, [], "known")) !== null;
    const answers = known ? await api.unityImported(key, packages, "changed") : null;
    if (!answers) unread += 1;
    answers?.forEach((answer, n) => {
      const share = shareOf(answer);
      if (share) found[n]?.push({ project: name, share });
    });
  }
  return { rows: found, unread };
}

export default function VrchatPanel({ api, objectId, press }: PanelProps): React.JSX.Element {
  const [state, setState] = useState<State | undefined>(undefined);
  const [all, setAll] = useState(false);
  const [where, setWhere] = useState<Whereabouts | undefined>(undefined);
  const [looking, setLooking] = useState(false);
  const [said, setSaid] = useState<{ readonly tone: "success" | "critical"; readonly text: string } | undefined>(undefined);

  useEffect(() => {
    let live = true;
    setState(undefined);
    setWhere(undefined);
    api
      .objectFlat(objectId)
      .then((object) => packagesOf(api, object))
      .then((found) => {
        if (live) setState(found);
        // An extra, and no reason for the list to wait or to fail.
        if (found.rows.length > 0) {
          whereabouts(api, found.rows, false)
            .then((next) => {
              if (live) setWhere(next);
            })
            .catch(() => undefined);
        }
      })
      .catch((error: unknown) => {
        if (live) setState({ problem: problemIn(error) });
      });
    return () => {
      live = false;
    };
  }, [api, objectId]);

  if (!state) return <Spinner size="small" aria-label={t("Looking for Unity packages")} />;
  if ("problem" in state) return <Text size="small">{state.problem}</Text>;

  const open = (row: PackageRow): void => {
    if (!press) return;
    press((lent) => lent.fileOpen(row.file.path, row.file.member ?? null))
      .then(() => setSaid({ tone: "success", text: t("{name} was handed to Unity", { name: row.name }) }))
      .catch((error: unknown) => setSaid({ tone: "critical", text: problemIn(error) }));
  };

  const look = (): void => {
    setLooking(true);
    whereabouts(api, state.rows, true)
      .then(setWhere)
      .catch((error: unknown) => setSaid({ tone: "critical", text: problemIn(error) }))
      .finally(() => setLooking(false));
  };

  const shown = all ? state.rows : state.rows.slice(0, SHOWN);
  return (
    <div className="vrc-packages">
      {state.rows.length === 0 ? (
        <Text size="small" className="vrc-quiet">{t("No Unity package inside.")}</Text>
      ) : (
        <Text size="small" className="vrc-quiet">
          {t("Open the Unity project first, then the package. Unity asks what to import.")}
        </Text>
      )}
      <ul className="vrc-package-list">
        {shown.map((row, n) => (
          <li key={`${row.file.path}/${row.file.member ?? ""}`}>
            <PackageIcon size={16} />
            <span className="vrc-package-name" title={row.file.member ? `${row.file.path} / ${row.file.member}` : row.file.path}>
              {row.name}
              <span className="vrc-quiet">{sizeSuffix(row.file.size)}</span>
            </span>
            {row.avatars.map((avatar) => (
              <Label key={avatar.id} variant={row.ready ? "success" : "secondary"}>{avatar.label}</Label>
            ))}
            {where?.rows[n]?.map(({ project, share }) => (
              <Label key={project} variant={share === "whole" ? "accent" : "secondary"}>
                {share === "whole" ? t("In {project}", { project }) : t("Partly in {project}", { project })}
              </Label>
            ))}
            {press && (
              <Button size="small" onClick={() => open(row)} aria-label={t("Import {name} into Unity", { name: row.name })}>
                {t("Import into Unity")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {state.rows.length > shown.length && (
        <Button size="small" variant="invisible" onClick={() => setAll(true)}>
          {t("Show all {n}", { n: state.rows.length })}
        </Button>
      )}
      {where && where.unread > 0 && (
        <Button size="small" variant="invisible" loading={looking} onClick={look}>
          {tn(where.unread, "Look whether {n} Unity project has it", "Look whether {n} Unity projects have it")}
        </Button>
      )}
      {state.unreadable.length > 0 && (
        <Text size="small" className="vrc-quiet">{t("Could not look inside {names}", { names: state.unreadable.join(", ") })}</Text>
      )}
      {said && <InlineMessage variant={said.tone}>{said.text}</InlineMessage>}
    </div>
  );
}
