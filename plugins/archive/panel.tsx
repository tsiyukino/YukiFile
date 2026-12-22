/**
 * What an archive holds, on screen.
 *
 * The deciding is in `panel.ts` and stays there: `summarise` is a pure
 * function of a listing, tested without a DOM, and this only turns its answer
 * into elements. Splitting them is what lets the interesting question — which
 * of 4000 entries to show — be tested without rendering anything.
 *
 * This is the first plugin component, and it uses no privilege the core would
 * not give a third party: it is handed an `api` built from the allowlist, and
 * it imports nothing from the host beyond the panel contract.
 */

import { Label, Spinner, Stack, Text } from "@primer/react";
import { useEffect, useState } from "react";

import { t, tn } from "../../src/i18n/index.js";
import type { PanelProps } from "../../src/plugin-host/panel.js";
import { sizeInWords } from "../../src/ui/words.js";
import { isProblem, open, type PanelState } from "./panel.js";

export default function ArchivePanel({ api, objectId }: PanelProps): React.JSX.Element {
  const [state, setState] = useState<PanelState | undefined>(undefined);

  useEffect(() => {
    let current = true;

    // Where the object sits comes with the resolved object; the region does
    // not carry it. The first file location is the archive.
    api
      .objectFlat(objectId)
      .then((object) => {
        const location = object.locations.find((at) => at.kind === "file");
        if (!location) return { problem: t("This object has no file on disk.") };
        return open(api, location.path);
      })
      .then((next) => {
        // The object can change while a listing is in flight. Dropping a late
        // answer is the difference between a stale panel and a correct one.
        if (current) setState(next);
      })
      .catch((error: unknown) => {
        if (current) setState({ problem: String(error) });
      });

    return () => {
      current = false;
    };
  }, [api, objectId]);

  if (!state) return <Spinner aria-label={t("Reading the archive")} />;

  if (isProblem(state)) {
    return <Text size="small">{state.problem}</Text>;
  }

  return (
    <Stack gap="condensed">
      <Text size="small">
        {tn(state.files, "{n} file", "{n} files")}
        {state.folders > 0 && `, ${tn(state.folders, "{n} folder", "{n} folders")}`} ·{" "}
        {t("{size} unpacked", { size: sizeInWords(state.unpacked) })}
      </Text>

      {state.escaping.length > 0 && (
        // Nothing is extracted, so these cannot overwrite anything today.
        // They are shown because the names reach a screen, and because
        // whoever adds an extract command needs to have seen them first.
        <Label variant="attention">
          {tn(state.escaping.length, "{n} entry escapes the archive", "{n} entries escape the archive")}
        </Label>
      )}

      <Stack gap="none">
        {state.rows.map((row) => (
          <Text key={row.path} size="small">
            {row.path}
            {row.isDir ? "/" : ` · ${sizeInWords(row.size)}`}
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
