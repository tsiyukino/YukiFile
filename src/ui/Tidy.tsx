/**
 * Keeping the library and the disk in good order: what moved, what is there
 * twice, what is left over, what has no picture.
 */

import { Button } from "@primer/react";
import { FileDirectoryIcon } from "@primer/octicons-react";

import { t, tn } from "../i18n/index.js";
import type { ObjectId, SpareArchive } from "../plugin-host/commands.js";
import type { Command } from "./command.js";
import { Duplicates } from "./Duplicates.js";
import { isArchive, recycleFiles, revealFile } from "./fileWork.js";
import { Findings, type Finding } from "./Findings.js";
import { forgetObjects, type ObjectWork } from "./objectWork.js";
import { PageHead } from "./PageHead.js";
import { describe } from "./problem.js";
import { Rescan } from "./Rescan.js";
import { Section } from "./Section.js";
import { sizeInWords } from "./words.js";

export interface TidyProps {
  readonly work: ObjectWork;
  /** The library-wide actions, for the scans and the cover hunt. */
  readonly commands: readonly Command[];
  /** Work out folders for the whole library from what is known. */
  readonly onArrange: () => void;
  readonly onOpen: (id: ObjectId) => void;
}

/** The groups of library commands that keep a library tidy. */
const TIDYING = ["plugins", "covers"];

export function Tidy({ work, commands, onArrange, onOpen }: TidyProps): React.JSX.Element {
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
        <Section
          title={t("Arrange files by a pattern")}
          detail={t("Folders made from what the library knows, such as category, then shop, then title. You see every move before it is made.")}
          end={
            <Button leadingVisual={FileDirectoryIcon} onClick={onArrange}>
              {t("Arrange…")}
            </Button>
          }
        />
        {work.archives.length > 0 && (
          <Section
            title={t("Archives already unpacked")}
            detail={t("Archives with everything in them, byte for byte, already in a folder beside them.")}
          >
            <SpareArchives work={work} />
          </Section>
        )}
        <Section title={t("Duplicate files")}>
          <Duplicates app={work.app} work={work} />
        </Section>
        <Section title={t("Empty folders")} detail={t("Folders with no file anywhere in them.")}>
          <EmptyFolders work={work} />
        </Section>
        <Section
          title={t("Entries with no files")}
          detail={t("What the library still remembers of things no longer on the disk. Rescan first, so that it knows what is gone.")}
        >
          <Placeless work={work} onOpen={onOpen} />
        </Section>
      </div>
    </div>
  );
}

function EmptyFolders({ work }: { readonly work: ObjectWork }): React.JSX.Element {
  return (
    <Findings
      find={t("Find empty folders")}
      none={t("No folder is empty.")}
      found={(all) => tn(all.length, "1 empty folder", "{n} empty folders")}
      look={async () =>
        (await work.app.folderEmpty()).map((path): Finding => ({ key: path, title: path, onOpen: () => void revealFile(work, path) }))
      }
      act={(chosen) => tn(chosen.length, "Clear away 1 folder", "Clear away {n} folders")}
      run={async (chosen) => {
        try {
          const gone = await work.app.folderClear(chosen.map((row) => row.key));
          work.onReport({
            tone: "success",
            title: tn(gone, "Cleared away 1 empty folder", "Cleared away {n} empty folders"),
            undo: "folder.clear",
          });
          work.onChanged();
          return true;
        } catch (error: unknown) {
          work.onReport({ tone: "critical", title: t("Nothing was changed"), detail: describe(error) });
          return false;
        }
      }}
    />
  );
}

function Placeless({ work, onOpen }: { readonly work: ObjectWork; readonly onOpen: (id: ObjectId) => void }): React.JSX.Element {
  return (
    <Findings
      find={t("Find entries with no files")}
      none={t("Every entry has a file or holds something.")}
      found={(all) => tn(all.length, "1 entry has no files", "{n} entries have no files")}
      look={async () => {
        const ids = await work.app.objectPlaceless();
        const rows = ids.length > 0 ? await work.api.objectSummaries(ids) : [];
        return rows.map((row): Finding => ({ key: row.id, title: row.name ?? t("Untitled"), onOpen: () => onOpen(row.id) }));
      }}
      danger
      act={(chosen) => tn(chosen.length, "Forget 1 entry…", "Forget {n} entries…")}
      run={(chosen) => forgetObjects(work, chosen.map((row) => row.key))}
    />
  );
}

type SpareRow = Finding & { readonly spare: SpareArchive };

/** Two entries for what is one product: the archive's and its folder's. */
function isTwo({ archive_object: archive, folder_object: folder }: SpareArchive): boolean {
  return archive !== null && folder !== null && archive !== folder;
}

function SpareArchives({ work }: { readonly work: ObjectWork }): React.JSX.Element {
  return (
    <Findings<SpareRow>
      find={t("Find unpacked archives")}
      none={t("No archive lies unpacked beside itself.")}
      found={(all) =>
        t("{n} archives lie unpacked. Recycling them frees {size}.", {
          n: all.length,
          size: sizeInWords(all.reduce((sum, { spare }) => sum + spare.size, 0)),
        })
      }
      look={async () => {
        const files = (await work.api.fsWalk(null)).filter((entry) => entry.kind === "file" && isArchive(work, entry.path));
        const spares = await work.app.archiveUnpacked(files.map((entry) => entry.path));
        return spares.map((spare) => ({
          key: spare.archive,
          title: spare.archive,
          detail: isTwo(spare) ? t("in {folder}, as an entry of its own", { folder: spare.folder }) : t("in {folder}", { folder: spare.folder }),
          end: <span className="yk-muted">{sizeInWords(spare.size)}</span>,
          onOpen: () => void revealFile(work, spare.archive),
          spare,
        }));
      }}
      danger
      act={(chosen) => tn(chosen.length, "Recycle 1 archive…", "Recycle {n} archives…")}
      run={(chosen) =>
        recycleFiles(work, chosen.map((row) => row.key), {
          body: t("The folders stay, and what the library recorded about the archives stays with them."),
          // What was written about an archive goes to its folder's entry
          // first, or it would be forgotten with the archive.
          before: async () => {
            for (const { spare } of chosen) {
              if (isTwo(spare) && spare.folder_object && spare.archive_object) {
                await work.app.objectsMerge(spare.folder_object, [spare.archive_object]);
              }
            }
          },
        })
      }
    />
  );
}
