/**
 * Whose word a page shows when two plugins name the same field.
 *
 * The one library-wide rule: a title from Booth and a title from a file's own
 * metadata are both kept, and this order says which is drawn.
 */

import { IconButton } from "@primer/react";
import { ArrowDownIcon, ArrowUpIcon } from "@primer/octicons-react";

import { label, t } from "../../i18n/index.js";
import type { AppApi } from "../../plugin-host/commands.js";
import { Section } from "../Section.js";
import type { Stored } from "../Settings.js";

/** The core's source for what it found by itself (`store::path::FOUND`). */
const FOUND = "found";

export interface SourcesProps {
  readonly app: AppApi;
  readonly stored: Stored;
  readonly onChanged: () => void;
}

export function Sources({ app, stored, onChanged }: SourcesProps): React.JSX.Element {
  const { mounts, working, run } = stored;

  const move = (index: number, by: -1 | 1): void => {
    const next = [...mounts];
    const [row] = next.splice(index, 1);
    if (!row) return;
    next.splice(index + by, 0, row);
    run(() => app.mountOrderSet(next.map(({ namespace, instance }) => ({ namespace, instance }))), onChanged);
  };

  return (
    <Section
      title={t("Order of sources")}
      detail={t(
        "When two sources name the same thing, a title or a price, the higher one is shown. What you type yourself always comes first.",
      )}
    >
      {mounts.length === 0 && <p className="yk-muted">{t("Nothing has filled in anything yet.")}</p>}
      <ol className="yk-order">
        {mounts.map((mount, index) => {
          const name = `${label(mount.namespace)}${mount.instance === 1 ? "" : ` #${mount.instance}`}`;
          return (
            <li key={`${mount.namespace}#${mount.instance}`} className="yk-order-row">
              <span className="yk-order-place">{index + 1}</span>
              <span className="yk-order-name">{name}</span>
              {mount.namespace === FOUND ? (
                // The core sorts it last whatever order is written.
                <span className="yk-muted yk-order-fixed">{t("always last")}</span>
              ) : (
                <>
                  <IconButton
                    icon={ArrowUpIcon}
                    size="small"
                    variant="invisible"
                    disabled={working || index === 0}
                    onClick={() => move(index, -1)}
                    aria-label={t("Move {name} up", { name })}
                  />
                  <IconButton
                    icon={ArrowDownIcon}
                    size="small"
                    variant="invisible"
                    disabled={working || index === mounts.length - 1 || mounts[index + 1]?.namespace === FOUND}
                    onClick={() => move(index, 1)}
                    aria-label={t("Move {name} down", { name })}
                  />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
