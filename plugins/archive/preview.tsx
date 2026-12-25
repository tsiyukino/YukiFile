/**
 * What an archive holds, with the pictures shown and the readme a press away.
 *
 * What can be looked at comes first: a person going through downloads wants
 * the promo picture and the terms, and the two hundred files after them only
 * as a list.
 */

import { Spinner } from "@primer/react";
import { useEffect, useState } from "react";

import { t, tn } from "../../src/i18n/index.js";
import type { ArchiveMember } from "../../src/plugin-host/commands.js";
import type { PreviewProps } from "../../src/plugin-host/panel.js";
import { placeholderFor } from "../../src/ui/grid.js";
import { Tiles } from "../../src/ui/Tiles.js";
import { sizeInWords } from "../../src/ui/words.js";
import { describe } from "./panel.js";
import { sorted, SHOWN } from "./preview.js";
import "./archive.css";

export default function ArchivePreview({ api, at, looks, onLook }: PreviewProps): React.JSX.Element {
  const [members, setMembers] = useState<readonly ArchiveMember[] | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    api.archiveList(at.path).then(
      (next) => {
        if (live) setMembers(next);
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
  if (!members) return <Spinner aria-label={t("Reading the archive")} />;

  const { seen, rest, files, unpacked } = sorted(members, looks);
  const among = seen.map((member) => member.path);
  return (
    <div className="ar-look">
      <p className="yk-muted">
        {tn(files, "{n} file", "{n} files")} · {t("{size} unpacked", { size: sizeInWords(unpacked) })}
      </p>
      {seen.length > 0 && (
        <Tiles
          label={t("Things to look at")}
          tiles={seen.map((member) => {
            const kind = placeholderFor({ path: member.path, kind: "file" });
            return {
              key: member.path,
              name: member.path.split("/").pop() ?? member.path,
              detail: sizeInWords(member.size),
              kind,
              picture: kind === "image" ? () => api.archiveMemberUrl(at.path, member.path) : undefined,
              onOpen: () => onLook(member.path, among),
            };
          })}
        />
      )}
      {rest.length > 0 && (
        <ul className="ar-rest" aria-label={t("Everything else")}>
          {rest.slice(0, SHOWN).map((member) => (
            <li key={member.path}>
              <span>{member.path}</span>
              <span className="yk-muted">{sizeInWords(member.size)}</span>
            </li>
          ))}
          {rest.length > SHOWN && <li className="yk-muted">{t("and {n} more", { n: rest.length - SHOWN })}</li>}
        </ul>
      )}
    </div>
  );
}
