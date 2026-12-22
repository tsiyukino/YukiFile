/** Choosing a folder inside the library, one level at a time. */

import { ActionList, Dialog, Spinner, Stack, Text } from "@primer/react";
import { FileDirectoryFillIcon } from "@primer/octicons-react";
import { InlineMessage } from "@primer/react/experimental";
import { useEffect, useState } from "react";

import { t } from "../i18n/index.js";
import type { Api } from "../plugin-host/commands.js";
import { pathOf } from "./disk.js";
import { describe } from "./problem.js";
import { Trail } from "./Trail.js";

export interface FolderPickerProps {
  readonly api: Api;
  readonly title: string;
  readonly action: string;
  /** The folder's path, `""` for the root, or `undefined` for never mind. */
  readonly onAnswer: (folder: string | undefined) => void;
}

export function FolderPicker({ api, title, action, onAnswer }: FolderPickerProps): React.JSX.Element {
  const [trail, setTrail] = useState<readonly string[]>([]);
  const [folders, setFolders] = useState<readonly string[] | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const here = pathOf(trail);

  useEffect(() => {
    let current = true;
    setFolders(undefined);
    setProblem(undefined);
    api
      .fsWalk(here === "" ? null : here, 1)
      .then((entries) => {
        if (current) setFolders(entries.filter((entry) => entry.kind === "folder").map((entry) => entry.path));
      })
      .catch((error: unknown) => {
        if (current) setProblem(describe(error));
      });
    return () => {
      current = false;
    };
  }, [api, here]);

  return (
    <Dialog
      title={title}
      width="large"
      onClose={() => onAnswer(undefined)}
      footerButtons={[
        { buttonType: "default", content: t("Cancel"), onClick: () => onAnswer(undefined) },
        { buttonType: "primary", content: action, onClick: () => onAnswer(here) },
      ]}
    >
      <Stack gap="condensed">
        <Trail steps={trail} onStep={(depth) => setTrail(trail.slice(0, depth))} />
        {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
        {!folders && !problem && <Spinner size="small" aria-label={t("Reading the disk")} />}
        <div className="yk-pick">
          {folders?.length === 0 && (
            <Text size="small" className="yk-muted">
              {t("No folders inside this one.")}
            </Text>
          )}
          {folders && folders.length > 0 && (
            <ActionList>
              {folders.map((name) => (
                <ActionList.Item key={name} onSelect={() => setTrail([...trail, name])}>
                  <ActionList.LeadingVisual>
                    <FileDirectoryFillIcon />
                  </ActionList.LeadingVisual>
                  {name}
                </ActionList.Item>
              ))}
            </ActionList>
          )}
        </div>
      </Stack>
    </Dialog>
  );
}
