/**
 * What a person can ask of a VRChat library as a whole.
 *
 * Scan finds products and reads the ones it had not seen; identify goes back
 * over products that still lack something, for after an avatar was added to
 * the names or a shop's folder was renamed. Both go through `import.propose`
 * like any other source.
 */

import { t, tn } from "../../src/i18n/index.js";
import type { Api, ObjectId } from "../../src/plugin-host/commands.js";
import type { ActionResult, LibraryActionProps } from "../../src/plugin-host/panel.js";
import { settingKey } from "../../src/plugin-host/types.js";
import { type Identified, identifyObjects, isLacking } from "./identifying.js";
import { fetchAllListings } from "./listings.js";
import { DEPTH_SETTING, depthFrom, documentFor, OLD_DEPTH_SETTING, planFrom, PLUGIN } from "./vrchat.js";

/** How many object ids are asked for at a time. */
const PAGE = 500;

export async function runLibraryAction({ api, action, progress }: LibraryActionProps): Promise<ActionResult> {
  switch (action) {
    case "scan products":
      return scan(api, progress);
    case "identify products":
      return identifyLacking(api, progress);
    case "fetch booth listings":
      return fetchAllListings(api, undefined, progress);
    default:
      return { summary: t("{action} is not something this plugin does", { action }), changed: false };
  }
}

async function scan(api: Api, progress: LibraryActionProps["progress"]): Promise<ActionResult> {
  // How deep the groupings go is the library's to say, once, in its settings.
  const depth = depthFrom((await api.settingGet(settingKey(PLUGIN, DEPTH_SETTING))) ?? (await api.settingGet(OLD_DEPTH_SETTING)));
  const proposed = await planFrom(api, depth);
  if (proposed.length === 0) return { summary: t("Nothing on disk"), changed: false };

  const before = new Set((await api.pathList()).map((known) => known.path));
  const outcome = await api.importPropose("vrchat scan", documentFor(proposed));

  // Only what was not here before is read. Reading opens every archive, and
  // doing that to a whole library on every scan would make scanning a chore.
  const products = new Set(proposed.flatMap((entry) => (entry.isProduct && !before.has(entry.path) ? [entry.path] : [])));
  const fresh = (await api.pathList()).filter((known) => products.has(known.path)).map((known) => known.object);
  const identified = await identifyObjects(api, fresh, progress);

  const parts = [t("{n} added", { n: outcome.objects_created })];
  if (identified.read > 0) parts.push(...inWords(identified));
  if (outcome.pending !== null) parts.push(t("some need review"));
  return { summary: parts.join(", "), changed: outcome.objects_created > 0 || outcome.written > 0 || identified.named > 0 };
}

async function identifyLacking(api: Api, progress: LibraryActionProps["progress"]): Promise<ActionResult> {
  const lacking: ObjectId[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await api.objectQuery({ properties: ["vrchat"] }, "name", offset, PAGE);
    for (const id of page.ids) {
      const [object, edges] = await Promise.all([api.objectFlat(id), api.objectEdges(id)]);
      if (object.locations.length > 0 && isLacking(object, edges)) lacking.push(id);
    }
    if (page.ids.length === 0 || offset + page.ids.length >= page.total) break;
  }
  if (lacking.length === 0) return { summary: t("Every product has its avatars, category and vendor"), changed: false };
  const identified = await identifyObjects(api, lacking, progress);
  return { summary: inWords(identified).join(", "), changed: identified.named > 0 };
}

function inWords({ read, named, unreadable }: Identified): string[] {
  const parts = [t("{named} of {read} products identified from their files", { named, read })];
  if (unreadable.length > 0) parts.push(tn(unreadable.length, "{n} archive could not be read", "{n} archives could not be read"));
  return parts;
}
