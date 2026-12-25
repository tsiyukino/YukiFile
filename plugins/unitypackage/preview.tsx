/**
 * What a Unity package holds, by the pictures Unity took of it.
 *
 * Every asset with a picture as a tile, then the rest by path. The pictures
 * are 128 pixels a side and in the package already, so a package shows what
 * it is without a Unity project to import it into.
 */

import { Spinner } from "@primer/react";
import { useEffect, useState } from "react";

import { t, tn } from "../../src/i18n/index.js";
import type { UnityAsset } from "../../src/plugin-host/commands.js";
import type { PreviewProps } from "../../src/plugin-host/panel.js";
import { placeholderFor } from "../../src/ui/grid.js";
import { Tiles } from "../../src/ui/Tiles.js";
import { sizeInWords } from "../../src/ui/words.js";
import { describe, summarise } from "./panel.js";

const SHOWN = 200;

export default function UnityPackagePreview({ api, at }: PreviewProps): React.JSX.Element {
  const [assets, setAssets] = useState<readonly UnityAsset[] | undefined>(undefined);
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());
  const [problem, setProblem] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    api.unitypackageList(at.path, at.member ?? null).then(
      (next) => {
        if (!live) return;
        setAssets(next);
        if (!next.some((asset) => asset.has_preview)) return;
        // The names are worth having without the pictures.
        api.unitypackagePreviews(at.path, at.member ?? null).then(
          (found) => {
            if (live) setPictures(new Map(found.map(({ guid, url }) => [guid, url])));
          },
          () => undefined,
        );
      },
      (thrown: unknown) => {
        if (live) setProblem(describe(thrown));
      },
    );
    return () => {
      live = false;
    };
  }, []);

  if (problem) return <p className="yk-look-note">{problem}</p>;
  if (!assets) return <Spinner aria-label={t("Reading the package")} />;

  const { files, unpacked } = summarise(assets);
  const drawn = assets.filter((asset) => asset.size !== null);
  const tiles = [...drawn.filter((asset) => pictures.has(asset.guid)), ...drawn.filter((asset) => !pictures.has(asset.guid))].slice(0, SHOWN);
  return (
    <div style={{ height: "100%", overflow: "auto", padding: "var(--base-size-16)" }}>
      <p className="yk-muted" style={{ margin: "0 0 var(--base-size-12)" }}>
        {tn(files, "{n} asset", "{n} assets")} · {sizeInWords(unpacked)}
        {files > tiles.length && ` · ${t("and {n} more", { n: files - tiles.length })}`}
      </p>
      <Tiles
        label={at.member ?? at.path}
        tiles={tiles.map((asset) => {
          const picture = pictures.get(asset.guid);
          return {
            // A tile drawn before its picture came has to start over with it.
            key: `${asset.guid}${picture ? "+" : ""}`,
            name: asset.path.split("/").pop() ?? asset.path,
            detail: asset.path.split("/").slice(1, -1).join("/"),
            kind: placeholderFor({ path: asset.path, kind: "file" }),
            picture: picture ? async () => picture : undefined,
          };
        })}
      />
    </div>
  );
}
