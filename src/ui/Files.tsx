/**
 * The library's folders, as a file manager.
 *
 * Shows what the disk has, one folder at a time, and marks what the library
 * recorded, so what is left is what somebody might want to add. A folder is
 * entered by clicking it; a recorded file opens its object and a new one
 * offers to become one. Everything else a file manager does -- open with the
 * system's program, rename, move, make a folder, recycle, bring files in --
 * goes through `fileWork.ts`, where the core keeps the library's own record
 * in step with the disk.
 *
 * The comparison of the two lives in `disk.ts`, and is checked there.
 */

import { Button, Checkbox, FormControl, IconButton, Label, Spinner, Text, TextInput } from "@primer/react";
import {
  FileDirectoryFillIcon,
  FileIcon,
  FileSymlinkFileIcon,
  InfoIcon,
  KebabHorizontalIcon,
  LinkExternalIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from "@primer/octicons-react";
import { InlineMessage } from "@primer/react/experimental";
import { useEffect, useState } from "react";

import { dateOf, t, tn } from "../i18n/index.js";
import type { Api, ObjectId, PathAt } from "../plugin-host/commands.js";
import type { ArrangeMode } from "./Arrange.js";
import { menuAt, type Command, type Point } from "./command.js";
import type { Dialogs } from "./desktop.js";
import { pathOf, rowsFor, showing, type DiskRow } from "./disk.js";
import { bringFiles, moveFiles, newFolder, openFile, recycleFiles, renameFile, revealFile, lookCommands, unpackCommands, type FileWork } from "./fileWork.js";
import { CommandMenu, ContextMenu } from "./Menu.js";
import { keyOf } from "./look.js";
import { PageHead } from "./PageHead.js";
import { describe } from "./problem.js";
import { Trail } from "./Trail.js";
import { sizeInWords } from "./words.js";

export interface FilesProps {
  readonly api: Api;
  readonly work: FileWork;
  readonly dialogs: Dialogs;
  /** Changes when the library does, so recorded marks are re-read. */
  readonly generation: number;
  /** Folder names from the root down to the one shown. */
  readonly trail: readonly string[];
  readonly onTrail: (trail: readonly string[]) => void;
  /** Open the object behind a recorded row. */
  readonly onSelect: (id: ObjectId) => void;
  /** Make an object of a row nothing recorded. */
  readonly onAdd: (at: PathAt) => void;
  /** Give several of them new names, or new places, at once. */
  readonly onArrange: (mode: ArrangeMode, paths: readonly string[]) => void;
}

interface Listing {
  readonly rows: readonly DiskRow[];
  /** Which object sits at each recorded path. */
  readonly objects: ReadonlyMap<string, ObjectId>;
}

/** One folder's rows, read again when the library or the folder changes. */
function useListing(api: Api, folder: string, generation: number): { listing: Listing | undefined; problem: string | undefined } {
  const [listing, setListing] = useState<(Listing & { folder: string }) | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    setProblem(undefined);
    // Both at once rather than the listing first and the marks after: a list
    // that draws unmarked and then marks itself is one where a person can
    // add something recorded in the half-second between.
    Promise.all([api.fsWalk(folder === "" ? null : folder, 1), api.pathList()])
      .then(([walked, known]) => {
        if (!live) return;
        const objects = new Map(known.map((entry) => [entry.path, entry.object]));
        setListing({ folder, objects, rows: rowsFor(walked, folder, new Set(objects.keys())) });
      })
      .catch((error: unknown) => {
        if (live) setProblem(describe(error));
      });
    return () => {
      live = false;
    };
  }, [api, folder, generation]);

  // Rows of the folder left behind are not this folder's.
  return { listing: listing?.folder === folder ? listing : undefined, problem };
}

export function Files({ api, work, dialogs, generation, trail, onTrail, onSelect, onAdd, onArrange }: FilesProps): React.JSX.Element {
  const folder = pathOf(trail);
  const { listing, problem } = useListing(api, folder, generation);
  const [hideKnown, setHideKnown] = useState(false);
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<{ readonly row: DiskRow; readonly at: Point } | undefined>(undefined);

  const go = (next: readonly string[]): void => {
    setPicked(new Set());
    setTyped("");
    onTrail(next);
  };

  const rows = listing?.rows ?? [];
  const needle = typed.trim().toLowerCase();
  const shown = showing(rows, hideKnown).filter((row) => row.name.toLowerCase().includes(needle));
  const chosen = shown.filter((row) => picked.has(row.path)).map((row) => row.path);

  const choose = (row: DiskRow): void => {
    if (row.kind === "folder") go([...trail, row.name]);
    else page(row);
  };
  const page = (row: DiskRow): void => {
    const id = listing?.objects.get(row.path);
    if (id !== undefined) onSelect(id);
    else onAdd({ path: row.path, kind: row.kind });
  };
  const toggle = (path: string): void =>
    setPicked((held) => {
      const next = new Set(held);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const bring = (pick: () => Promise<readonly string[]>): void =>
    void pick().then((from) => bringFiles(work, from, folder));

  return (
    <div>
      <PageHead
        title={trail[trail.length - 1] ?? t("Files")}
        above={<Trail steps={trail} onStep={(depth) => go(trail.slice(0, depth))} />}
        detail={
          listing &&
          `${tn(rows.length, "1 item", "{n} items")}${t(", ")}${t("{n} recorded", { n: rows.filter((row) => row.known).length })}`
        }
      >
        <Button leadingVisual={PlusIcon} onClick={() => void newFolder(work, folder)}>
          {t("New folder")}
        </Button>
        <CommandMenu
          commands={[
            { key: "files", group: "bring", label: t("Files…"), icon: FileIcon, run: () => bring(dialogs.pickFiles) },
            { key: "folders", group: "bring", label: t("Folders…"), icon: FileDirectoryFillIcon, run: () => bring(dialogs.pickFolders) },
          ]}
        >
          {t("Bring in")}
        </CommandMenu>
      </PageHead>

      <div className="yk-files-bar">
        <TextInput
          leadingVisual={SearchIcon}
          aria-label={t("Filter this folder")}
          placeholder={t("Filter this folder")}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
        <FormControl>
          <Checkbox checked={hideKnown} onChange={(event) => setHideKnown(event.target.checked)} />
          <FormControl.Label>{t("Hide recorded")}</FormControl.Label>
        </FormControl>
        {chosen.length > 0 && (
          <span className="yk-files-chosen">
            <Text size="small">{t("{n} selected", { n: chosen.length })}</Text>
            <Button size="small" leadingVisual={FileSymlinkFileIcon} onClick={() => void moveFiles(work, chosen)}>
              {t("Move to…")}
            </Button>
            <Button size="small" leadingVisual={PencilIcon} onClick={() => onArrange("rename", chosen)}>
              {t("Rename on disk…")}
            </Button>
            {unpackCommands(work, chosen)
              .slice(0, 1)
              .map((command) => (
                <Button key={command.key} size="small" leadingVisual={command.icon} onClick={command.run}>
                  {command.label}
                </Button>
              ))}
            <Button size="small" variant="danger" leadingVisual={TrashIcon} onClick={() => void recycleFiles(work, chosen)}>
              {t("Move to recycle bin…")}
            </Button>
          </span>
        )}
      </div>

      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      {!listing && !problem && <Spinner aria-label={t("Reading the disk")} />}

      {shown.length > 0 && (
        <table className="yk-table yk-files" aria-label={t("Files")}>
          <thead>
            <tr>
              <th className="yk-table-check" aria-label={t("Selected")} />
              <th>{t("Name")}</th>
              <th>{t("In the library")}</th>
              <th className="yk-table-number">{t("Size")}</th>
              <th>{t("Changed")}</th>
              <th aria-label={t("Actions")} />
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <Row
                key={row.path}
                row={row}
                picked={picked.has(row.path)}
                onPick={() => toggle(row.path)}
                onChoose={() => choose(row)}
                onMenu={(at) => setMenu({ row, at })}
              />
            ))}
          </tbody>
        </table>
      )}
      {listing && shown.length === 0 && (
        <Text as="p" className="yk-muted">
          {rows.length === 0
            ? t("This folder is empty. Drag files onto the window to bring them in.")
            : needle !== ""
              ? t("No match.")
              : t("Everything here is recorded.")}
        </Text>
      )}

      {menu && (
        <ContextMenu
          at={menu.at}
          label={menu.row.name}
          commands={rowCommands(menu.row, work, { onChoose: choose, onPage: page })}
          onClose={() => setMenu(undefined)}
        />
      )}
    </div>
  );
}

/** What can be done to one row. */
function rowCommands(
  row: DiskRow,
  work: FileWork,
  { onChoose, onPage }: { readonly onChoose: (row: DiskRow) => void; readonly onPage: (row: DiskRow) => void },
): Command[] {
  const { path } = row;
  return [
    ...(row.kind === "folder"
      ? [{ key: "enter", group: "open", label: t("Open folder"), icon: FileDirectoryFillIcon, run: () => onChoose(row) }]
      : [{ key: "open", group: "open", label: t("Open file"), icon: LinkExternalIcon, run: () => void openFile(work, path) }]),
    ...lookCommands(work, keyOf({ of: row.kind, path })),
    { key: "reveal", group: "open", label: t("Show in file manager"), icon: FileSymlinkFileIcon, run: () => void revealFile(work, path) },
    row.known
      ? { key: "page", group: "library", label: t("Open its page"), icon: InfoIcon, run: () => onPage(row) }
      : { key: "add", group: "library", label: t("Add to the library…"), icon: UploadIcon, run: () => onPage(row) },
    { key: "rename", group: "change", label: t("Rename on disk…"), icon: PencilIcon, run: () => void renameFile(work, path) },
    { key: "move", group: "change", label: t("Move to…"), icon: FileSymlinkFileIcon, run: () => void moveFiles(work, [path]) },
    ...unpackCommands(work, [path]),
    {
      key: "recycle",
      group: "remove",
      label: t("Move to recycle bin…"),
      icon: TrashIcon,
      danger: true,
      run: () => void recycleFiles(work, [path]),
    },
  ];
}

function Row({
  row,
  picked,
  onPick,
  onChoose,
  onMenu,
}: {
  readonly row: DiskRow;
  readonly picked: boolean;
  readonly onPick: () => void;
  readonly onChoose: () => void;
  readonly onMenu: (at: Point) => void;
}): React.JSX.Element {
  return (
    <tr data-selected={picked ? "true" : undefined} data-look={keyOf({ of: row.kind, path: row.path })} onClick={onChoose} onContextMenu={menuAt(onMenu)}>
      <td className="yk-table-check" onClick={(event) => event.stopPropagation()}>
        <input type="checkbox" checked={picked} aria-label={t("Select {name}", { name: row.name })} onChange={onPick} />
      </td>
      <td>
        <div className="yk-table-name">
          <span className={row.kind === "folder" ? "yk-file-icon yk-file-folder" : "yk-file-icon"}>
            {row.kind === "folder" ? <FileDirectoryFillIcon /> : <FileIcon />}
          </span>
          <button type="button" className="yk-table-title" data-look-by="">
            {row.name}
          </button>
        </div>
      </td>
      <td>{row.known && <Label variant="accent">{t("recorded")}</Label>}</td>
      <td className="yk-table-number">{row.size === null ? "" : sizeInWords(row.size)}</td>
      <td className="yk-muted">{row.mtime === null ? "" : dateOf(row.mtime)}</td>
      <td className="yk-table-end">
        <IconButton
          icon={KebabHorizontalIcon}
          size="small"
          variant="invisible"
          aria-label={t("What to do with {name}", { name: row.name })}
          onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            const box = event.currentTarget.getBoundingClientRect();
            onMenu({ x: box.left, y: box.bottom });
          }}
        />
      </td>
    </tr>
  );
}
