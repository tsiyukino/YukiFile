/**
 * An object's property instances as the regions of its page.
 *
 * Pure: which regions there are, which panels belong in each, and what
 * clearing one takes away. The page draws the answers.
 */

import type { AppApi, FlatObject, Region } from "../plugin-host/commands.js";
import type { Loaded } from "../plugin-host/loader.js";
import { panelComponent, type Panel } from "../plugin-host/panel.js";
import type { Contribution } from "../plugin-host/slots.js";
import type { ResolvedPanel } from "./PropertyRegion.js";

/**
 * The regions to draw: one per property the object carries.
 *
 * A property with no fields still gets a region, because a plugin's panel goes
 * inside it and a `.zip` is an archive before anything is written about it.
 * Regions that do hold fields keep them.
 */
export function regionsToShow(object: FlatObject): Region[] {
  const byKey = new Map(
    object.regions.map((region) => [`${region.property}#${region.instance}`, region]),
  );

  return object.carries.map((carried) => {
    const existing = byKey.get(carried);
    if (existing) return existing;

    const hash = carried.lastIndexOf("#");
    return {
      property: hash === -1 ? carried : carried.slice(0, hash),
      instance: hash === -1 ? 1 : Number(carried.slice(hash + 1)),
      fields: {},
    };
  });
}

/** How many instances of each property the object carries. */
export function instanceCounts(regions: readonly Region[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const region of regions) {
    counts.set(region.property, (counts.get(region.property) ?? 0) + 1);
  }
  return counts;
}

/**
 * The panels belonging in one region, with their modules resolved.
 *
 * A contribution whose module failed to load still appears, carrying
 * `undefined`. Dropping it would leave a silent gap; the region says which
 * plugin is missing instead.
 */
export function panelsIn(
  region: Region,
  contributions: readonly Contribution[],
  loaded: readonly Loaded[],
): ResolvedPanel[] {
  return contributions
    .filter(
      (c) => c.property === region.property && c.instance === region.instance,
    )
    .map((contribution) => ({
      plugin: contribution.plugin,
      component: componentFor(contribution, loaded),
    }));
}

/** The component a contribution names, if its module loaded and is one. */
function componentFor(
  contribution: Contribution,
  loaded: readonly Loaded[],
): Panel | undefined {
  const owner = loaded.find((entry) => entry.manifest.id === contribution.plugin);
  if (!owner) return undefined;
  return panelComponent(owner.modules.get(contribution.value));
}

/**
 * Clear what one property instance says about an object, or nothing to do.
 *
 * Its own fields, and every shared field it is a source of: a Booth fetch
 * writes the title, price, url, vendor and cover under `booth#1`, and those
 * live among the shared sources rather than in the region. Values a person
 * typed (bare) and other sources' values are not touched.
 */
export function pathsSaidBy(region: Region, object: FlatObject): string[] {
  const from = `${region.property}#${region.instance}`;
  const paths = Object.keys(region.fields).map((name) => `${from}/${name}`);
  for (const [field, sources] of Object.entries(object.shared)) {
    if (sources.some((source) => source.from === from)) paths.push(`${from}/${field}`);
  }
  return paths;
}

/**
 * The region's Clear, when it has anything to clear. The region re-reads after.
 *
 * The property is recorded as chosen first. An object that carried `booth`
 * only because a fetch wrote under it would otherwise stop carrying it, and
 * the section a person needs to type the right listing number into would go
 * with the wrong values. Clearing what a source said is not saying the
 * object is not that kind of thing.
 */
export function clearerFor(region: Region, object: FlatObject, app: AppApi): (() => Promise<void>) | undefined {
  const paths = pathsSaidBy(region, object);
  if (paths.length === 0) return undefined;
  return async () => {
    if (region.instance === 1) await app.objectPropertyAdd(object.id, region.property);
    for (const path of paths) await app.objectValueSet(object.id, path, "");
  };
}

