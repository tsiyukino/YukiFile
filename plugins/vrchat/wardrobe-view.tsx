/**
 * The wardrobe: pick an avatar, see everything there is for it.
 *
 * The page a person opens before dressing one, so it leads with faces rather
 * than names, and with the avatars whose base is in the library.
 */

import { PersonIcon } from "@primer/octicons-react";
import { useState } from "react";

import { label, t, tn } from "../../src/i18n/index.js";
import type { Summary } from "../../src/plugin-host/commands.js";
import type { ViewProps } from "../../src/plugin-host/panel.js";
import { ui } from "../../src/ui/kit.js";
import { Shelf, Shelves, summariesOf, useRead } from "./parts.js";
import { AVATARS } from "./roster.js";
import { type Slot, slotsOf } from "./wardrobe.js";

const { Blankslate, Button, CardGrid, InlineMessage, PageHead, Picture, Spinner } = ui;

export default function Wardrobe({ api, generation, onOpen, onShow }: ViewProps): React.JSX.Element {
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const { value, problem } = useRead(async () => {
    const slots = await slotsOf(api);
    const bases = await summariesOf(api, slots.flatMap((slot) => slot.base ?? []));
    return { slots, faces: new Map(bases.map((base) => [base.id, base.cover ?? null])) };
  }, [api, generation]);

  if (problem) return <InlineMessage variant="critical">{problem}</InlineMessage>;
  if (!value) return <Spinner aria-label={t("Reading the wardrobe")} />;
  const slot = value.slots.find((candidate) => candidate.id === chosen) ?? value.slots[0];
  if (!slot) return <NoAvatars />;

  return (
    <div className="vrc-wardrobe">
      <PageHead title={label("wardrobe")} detail={t("Pick an avatar to see what there is for it.")} />
      <ul className="vrc-avatars" aria-label={label(AVATARS)}>
        {value.slots.map((candidate) => (
          <li key={candidate.id}>
            <button type="button" aria-pressed={candidate.id === slot.id} onClick={() => setChosen(candidate.id)}>
              <span className="vrc-face" data-base={candidate.base !== undefined}>
                <Picture api={api} path={candidate.base && value.faces.get(candidate.base)}>
                  <PersonIcon size={24} />
                </Picture>
              </span>
              <span className="vrc-avatar-name">{candidate.label}</span>
              <span className="vrc-quiet">{candidate.onDisk.length}</span>
            </button>
          </li>
        ))}
      </ul>
      <Clothes key={slot.id} api={api} generation={generation} slot={slot} onOpen={onOpen} onShow={onShow} />
    </div>
  );
}

function NoAvatars(): React.JSX.Element {
  return (
    <Blankslate>
      <Blankslate.Visual>
        <PersonIcon size={24} />
      </Blankslate.Visual>
      <Blankslate.Heading>{t("No avatars yet")}</Blankslate.Heading>
      <Blankslate.Description>
        {t("Run Scan products from the library's menu. The avatars your files are made for appear here.")} {t(
          "Scanned already? Then your avatars are ones this plugin has not heard of. Add their names under Tags and names, and run Identify products.",
        )}
      </Blankslate.Description>
    </Blankslate>
  );
}

function Clothes({ api, generation, slot, onOpen, onShow }: Pick<ViewProps, "api" | "generation" | "onOpen" | "onShow"> & { readonly slot: Slot }): React.JSX.Element {
  const { value, problem } = useRead(
    async () => ({ onDisk: await summariesOf(api, slot.onDisk), listed: await summariesOf(api, slot.listed) }),
    [api, generation, slot],
  );
  const base = slot.base;
  const choose = (summary: Summary): void => onOpen(summary.id);

  return (
    <section aria-label={slot.label} className="vrc-clothes">
      <PageHead
        title={slot.label}
        detail={base === undefined ? t("The avatar itself is not in this library") : tn(slot.onDisk.length, "{n} product on disk", "{n} products on disk")}
      >
        {base !== undefined && <Button onClick={() => onOpen(base)}>{t("Open the avatar")}</Button>}
        <Button onClick={() => onShow({ terms: [{ vocab: AVATARS, term: slot.id }] })}>{t("Show in the library")}</Button>
      </PageHead>
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      {!value && !problem && <Spinner aria-label={t("Reading the wardrobe")} />}
      {value && <Shelves api={api} rows={value.onDisk} onChoose={choose} />}
      {value && value.listed.length > 0 && (
        <Shelf name={t("The shop says these fit, but there is no file for it here")} count={value.listed.length}>
          <CardGrid api={api} rows={value.listed} size="small" onChoose={choose} />
        </Shelf>
      )}
    </section>
  );
}
