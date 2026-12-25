/**
 * What something holds, as small pictures with names: a folder's files, an
 * archive's, a package's assets.
 *
 * Lighter than the grid's cards, which are objects with everything known
 * about them. These are names, and a picture where one can be had; each
 * picture is fetched when its tile is about to be seen, since for a member of
 * an archive that means unpacking it.
 */

import { useEffect, useRef, useState } from "react";

import { ICONS } from "./Card.js";
import type { Placeholder } from "./grid.js";

export interface Tile {
  readonly key: string;
  readonly name: string;
  readonly detail?: string | undefined;
  /** What to draw while there is no picture. */
  readonly kind: Placeholder;
  readonly picture?: (() => Promise<string>) | undefined;
  readonly onOpen?: (() => void) | undefined;
}

export function Tiles({ tiles, label }: { readonly tiles: readonly Tile[]; readonly label: string }): React.JSX.Element {
  return (
    <ul className="yk-tiles" aria-label={label}>
      {tiles.map((tile) => (
        <li key={tile.key}>
          <button type="button" className="yk-tile" title={tile.name} disabled={!tile.onOpen} onClick={tile.onOpen}>
            <TilePicture tile={tile} />
            <span className="yk-tile-name">{tile.name}</span>
            {tile.detail && <span className="yk-muted yk-tile-detail">{tile.detail}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function TilePicture({ tile }: { readonly tile: Tile }): React.JSX.Element {
  const box = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | undefined>(undefined);
  const picture = useRef(tile.picture);
  picture.current = tile.picture;
  const wanted = tile.picture !== undefined;

  useEffect(() => {
    const at = box.current;
    if (!at || !wanted) return;
    let live = true;
    const load = (): void =>
      void picture.current?.().then(
        (next) => {
          if (live) setUrl(next);
        },
        () => undefined,
      );
    if (typeof IntersectionObserver === "undefined") {
      load();
      return () => {
        live = false;
      };
    }
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        seen.disconnect();
        load();
      },
      { rootMargin: "200px" },
    );
    seen.observe(at);
    return () => {
      live = false;
      seen.disconnect();
    };
  }, [tile.key, wanted]);

  const Icon = ICONS[tile.kind];
  return (
    <span ref={box} className="yk-tile-picture" data-kind={url ? undefined : tile.kind}>
      {url ? <img src={url} alt="" decoding="async" onError={() => setUrl(undefined)} /> : <Icon size={24} />}
    </span>
  );
}
