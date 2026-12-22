/**
 * What an asset is for: getting it into Unity.
 *
 * What it is, who made it and what it fits are on the page above already.
 * This lists the packages inside, loose or still zipped, and hands one to the
 * system to open. Unity takes it from there, into whichever project is open,
 * with its own window asking what to import; nothing here writes to a project.
 */

import { PackageIcon } from "@primer/octicons-react";
import { useEffect, useState } from "react";

import { t } from "../../src/i18n/index.js";
import type { PanelProps } from "../../src/plugin-host/panel.js";
import { ui } from "../../src/ui/kit.js";
import { describe as problemIn } from "../../src/ui/problem.js";
import { sizeSuffix } from "../../src/ui/words.js";
import { type PackageRow, packagesOf } from "./packages.js";
import "./vrchat.css";

const { Button, InlineMessage, Label, Spinner, Text } = ui;

/** How many packages are listed before the rest are asked for. */
const SHOWN = 8;

type State = Awaited<ReturnType<typeof packagesOf>> | { readonly problem: string };

export default function VrchatPanel({ api, objectId, press }: PanelProps): React.JSX.Element {
  const [state, setState] = useState<State | undefined>(undefined);
  const [all, setAll] = useState(false);
  const [said, setSaid] = useState<{ readonly tone: "success" | "critical"; readonly text: string } | undefined>(undefined);

  useEffect(() => {
    let live = true;
    setState(undefined);
    api
      .objectFlat(objectId)
      .then((object) => packagesOf(api, object))
      .then((found) => {
        if (live) setState(found);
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
        {shown.map((row) => (
          <li key={`${row.file.path}/${row.file.member ?? ""}`}>
            <PackageIcon size={16} />
            <span className="vrc-package-name" title={row.file.member ? `${row.file.path} / ${row.file.member}` : row.file.path}>
              {row.name}
              <span className="vrc-quiet">{sizeSuffix(row.file.size)}</span>
            </span>
            {row.avatars.map((avatar) => (
              <Label key={avatar.id} variant={row.ready ? "success" : "secondary"}>{avatar.label}</Label>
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
      {state.unreadable.length > 0 && (
        <Text size="small" className="vrc-quiet">{t("Could not look inside {names}", { names: state.unreadable.join(", ") })}</Text>
      )}
      {said && <InlineMessage variant={said.tone}>{said.text}</InlineMessage>}
    </div>
  );
}
