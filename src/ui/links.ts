/**
 * The kinds of link an object can have, as the plugins declare them.
 *
 * A manifest's `links` says which vocabulary its terms come from and what an
 * object may be to one: an outfit `supports` an avatar, or is `owned` by it.
 * The page offers those and nothing invents another, so the words a library
 * uses for its links stay the plugins' few.
 */

import type { FlatObject } from "../plugin-host/commands.js";
import { bareName, type Manifest } from "../plugin-host/types.js";

/** One kind of link into one vocabulary. */
export interface LinkKind {
  readonly vocab: string;
  readonly kind: string;
}

/** What a link is called when nothing declares its vocabulary. */
const UNDECLARED = "about";

/** Every declared kind of link, the usual one of each vocabulary first. */
export function linksOf(plugins: readonly Manifest[]): LinkKind[] {
  const found = new Map<string, LinkKind>();
  for (const plugin of plugins) {
    for (const [vocab, kinds] of Object.entries(plugin.contributes?.links ?? {})) {
      for (const kind of kinds) found.set(`${kind} ${vocab}`, { vocab, kind });
    }
  }
  return [...found.values()];
}

/** The kinds of link into one vocabulary. Never empty: the first is the default. */
export function kindsFor(plugins: readonly Manifest[], vocab: string): string[] {
  const kinds = linksOf(plugins).flatMap((link) => (link.vocab === vocab ? [link.kind] : []));
  return kinds.length > 0 ? kinds : [UNDECLARED];
}

/**
 * The kinds worth offering on one object before it has any.
 *
 * A plugin that defines properties speaks about objects carrying them: an
 * avatar row on a research paper is noise. One that defines none, as tags
 * do, speaks about everything.
 */
export function offeredOn(object: Pick<FlatObject, "carries">, plugins: readonly Manifest[]): LinkKind[] {
  const carried = new Set(object.carries.map(bareName));
  return linksOf(
    plugins.filter((plugin) => {
      const properties = plugin.contributes?.properties ?? [];
      return properties.length === 0 || properties.some((property) => carried.has(property));
    }),
  );
}

/** The link a grouping has to what is in it. The grid draws these, one level at a time. */
export const CONTAINS = "contains";

/**
 * What a link between two objects may be called, offered as suggestions.
 * The schema holds any word; these are the ones the core itself reads.
 */
export const OBJECT_LINKS: readonly string[] = [CONTAINS, "requires", "supersedes", "patches"];
