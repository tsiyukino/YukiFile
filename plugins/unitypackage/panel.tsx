/**
 * A Unity package's contents, on screen.
 *
 * Same split as the archive panel: `panel.ts` decides, this draws. The one
 * thing worth a line of its own is the top-level folders, since that is where
 * a vendor's name sits and what a person searches a shop with.
 */

import { Label, Spinner, Stack, Text } from "@primer/react";
import { useEffect, useState } from "react";

import { t, tn } from "../../src/i18n/index.js";
import type { PanelProps } from "../../src/plugin-host/panel.js";
import { sizeInWords } from "../../src/ui/words.js";
import { isProblem, open, type PanelState } from "./panel.js";

export default function UnityPackagePanel({ api, objectId }: PanelProps): React.JSX.Element {
  const [state, setState] = useState<PanelState | undefined>(undefined);

  useEffect(() => {
    let current = true;
    api
      .objectFlat(objectId)
      .then((object) => {
        const location = object.locations.find((at) => at.kind === "file");
        if (!location) return { problem: t("This object has no file on disk.") };
        return open(api, location.path);
      })
      .then((next) => {
        if (current) setState(next);
      })
      .catch((error: unknown) => {
        if (current) setState({ problem: String(error) });
      });
    return () => {
      current = false;
    };
  }, [api, objectId]);

  if (!state) return <Spinner aria-label={t("Reading the package")} />;
  if (isProblem(state)) return <Text size="small">{state.problem}</Text>;

  return (
    <Stack gap="condensed">
      <Text size="small">
        {tn(state.files, "{n} asset", "{n} assets")}
        {state.folders > 0 && `, ${tn(state.folders, "{n} folder", "{n} folders")}`} · {sizeInWords(state.unpacked)}
        {state.previews > 0 && ` · ${tn(state.previews, "{n} with a preview", "{n} with previews")}`}
      </Text>

      {state.top.length > 0 && (
        <Stack direction="horizontal" gap="condensed" wrap="wrap">
          {state.top.map((folder) => (
            <Label key={folder}>{folder}</Label>
          ))}
        </Stack>
      )}

      <Stack gap="none">
        {state.rows.map((row) => (
          <Text key={row.path} size="small">
            {row.path}
            {row.size === null ? "/" : ` · ${sizeInWords(row.size)}`}
          </Text>
        ))}
      </Stack>

      {state.hidden > 0 && (
        <Text size="small" weight="light">
          {t("and {n} more", { n: state.hidden })}
        </Text>
      )}
    </Stack>
  );
}
