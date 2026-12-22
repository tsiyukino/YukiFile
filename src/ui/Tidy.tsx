/**
 * Keeping the library and the disk in good order: what moved, what is there
 * twice, what has no picture.
 */

import { Button } from "@primer/react";

import { t } from "../i18n/index.js";
import type { Command } from "./command.js";
import { Duplicates } from "./Duplicates.js";
import type { FileWork } from "./fileWork.js";
import { PageHead } from "./PageHead.js";
import { Rescan } from "./Rescan.js";
import { Section } from "./Section.js";

export interface TidyProps {
  readonly work: FileWork;
  /** The library-wide actions, for the scans and the cover hunt. */
  readonly commands: readonly Command[];
}

/** The groups of library commands that keep a library tidy. */
const TIDYING = ["plugins", "covers"];

export function Tidy({ work, commands }: TidyProps): React.JSX.Element {
  return (
    <div>
      <PageHead title={t("Tidy up")} detail={t("Bring the library back in line with the disk, and find what is spare.")} />
      <div className="yk-sections">
        <Section title={t("Match the disk")} detail={t("Finds files that moved, changed or went away outside Yukifile.")}>
          <Rescan app={work.app} onChanged={work.onChanged} />
        </Section>
        <Section title={t("Fill in what is missing")}>
          {commands
            .filter((command) => TIDYING.includes(command.group))
            .map((command) => (
              <div key={command.key} className="yk-switch-row">
                <div>
                  <strong>{command.label}</strong>
                  <div className="yk-muted yk-switch-caption">{command.detail}</div>
                </div>
                <Button leadingVisual={command.icon} disabled={command.disabled ?? false} onClick={command.run}>
                  {t("Run")}
                </Button>
              </div>
            ))}
        </Section>
        <Section title={t("Duplicate files")}>
          <Duplicates app={work.app} work={work} />
        </Section>
      </div>
    </div>
  );
}
