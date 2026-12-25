/**
 * What a person can press on one object.
 *
 * On an asset, read its files again. On a Booth listing, fetch it: the press is what lends this plugin the
 * network, for `booth.pm` and its shops and nothing else, and what the shop
 * said goes through `import.propose` like any other source: into empty
 * fields at once, and into a change set where a person already chose. The
 * picture is stored by the core and proposed as a path under `booth#1`, so
 * the page draws it offline from then on.
 */

import { t, tn } from "../../src/i18n/index.js";
import type { ActionResult, ObjectActionProps } from "../../src/plugin-host/panel.js";
import { listingFrom, listingUrl, listingValues, pageUrl, shopMismatch } from "./booth.js";
import { describe } from "../../src/ui/problem.js";
import { fitsFrom } from "./fits.js";
import { identifyObjects, SUPPORTS } from "./identifying.js";
import { AVATARS, rosterFrom, termRef, termsFor } from "./roster.js";
import { boothItem } from "./vrchat.js";

export async function runObjectAction({ api, action, objectId, property, instance }: ObjectActionProps): Promise<ActionResult> {
  switch (action) {
    case "fetch listing":
      return fetchListing(api, objectId, property, instance);
    case "identify":
      return readFiles(api, objectId);
    default:
      return { summary: t("{action} is not something this plugin does", { action }), changed: false };
  }
}

/** Read one product's files, whatever is already known about it. */
async function readFiles(api: ObjectActionProps["api"], objectId: ObjectActionProps["objectId"]): Promise<ActionResult> {
  const { named, unreadable } = await identifyObjects(api, [objectId]);
  const parts = [named > 0 ? t("Filled in from its files") : t("Its files say nothing new")];
  if (unreadable.length > 0) parts.push(t("could not read {names}", { names: unreadable.join(", ") }));
  return { summary: parts.join(", "), changed: named > 0 };
}

/** What a fetch did, with what the bulk run needs to report it. */
export interface Fetched extends ActionResult {
  /** The shop disagreed with the vendor the files or a person gave. */
  readonly mismatch?: { readonly shop: string; readonly files: string } | undefined;
}

/**
 * Fetch one listing and propose what it says. Shared by the button on one
 * object and the library action that presses it for every listing.
 *
 * `strict` refuses to write anything when the listing's shop disagrees with
 * the vendor already known: a run over a whole library would otherwise put
 * another shop's picture on a product whose listing number was wrong, which
 * is how an outfit came to show another shop's name. A person pressing
 * the button on one object is told, and the values are proposed anyway.
 */
export async function fetchListing(
  api: ObjectActionProps["api"],
  objectId: ObjectActionProps["objectId"],
  property: string,
  instance: number,
  strict = false,
): Promise<Fetched> {
  const object = await api.objectFlat(objectId);
  const own = listingValues(object, property, instance);
  const item = own["item_id"] ?? (own["url"] ? boothItem(own["url"]) : undefined);
  if (!item) {
    return { summary: t("No listing number recorded. Add the Booth URL first."), changed: false };
  }

  const path = object.locations[0]?.path;
  if (!path) {
    return { summary: t("This object is not on disk"), changed: false };
  }

  const response = await api.httpGet(listingUrl(item));
  if (response.status !== 200) {
    return { summary: t("Booth answered {status} for item {item}", { status: response.status, item }), changed: false };
  }
  const read = listingFrom(response.body);
  if (!read.ok) return { summary: read.problem, changed: false };

  const mismatch = shopMismatch(read.listing.vendor, object, property, instance);
  const warning = mismatch
    ? t("item {item} is by {shop}, but this object says {files}: check the listing number", { item, ...mismatch })
    : undefined;
  if (strict && mismatch) {
    return { summary: t("not written: {warning}", { warning: warning ?? "" }), changed: false, mismatch };
  }

  const values: Record<string, string> = {};
  const under = `${property}#${instance}`;
  if (read.listing.title) values[`${under}/title`] = read.listing.title;
  if (read.listing.price) values[`${under}/price`] = read.listing.price;
  if (read.listing.vendor) values[`${under}/vendor`] = read.listing.vendor;
  values[`${under}/url`] = pageUrl(item);

  // The picture is what a grid of products most needs, so a failure to get
  // it is said, never swallowed: it was swallowed once, and every fetch came
  // back "written" with no cover and no reason.
  let picture: string | undefined;
  for (const image of read.listing.images ?? []) {
    try {
      values[`${under}/cover`] = await api.coverFetch(image);
      picture = undefined;
      break;
    } catch (error: unknown) {
      picture = describe(error);
    }
  }

  const fits = fitsFrom(read.listing, rosterFrom(await api.termDetails(AVATARS)));
  const edges = fits.map((avatar) => ({ kind: SUPPORTS, term: termRef(avatar) }));
  const outcome = await api.importPropose(t("Booth listing {item}", { item }), JSON.stringify({
    version: 1,
    source: `booth:${item}`,
    terms: termsFor(fits),
    objects: [{ paths: [path], values, edges, reason: `fetched from ${pageUrl(item)}` }],
  }));

  const parts = [outcome.written > 0 ? tn(outcome.written, "{n} field filled in", "{n} fields filled in") : t("nothing new")];
  if (fits.length > 0) parts.push(tn(fits.length, "fits {n} avatar", "fits {n} avatars"));
  if (outcome.pending !== null) parts.push(t("some need review"));
  if (picture !== undefined) parts.push(t("no picture: {reason}", { reason: picture }));
  else if ((read.listing.images ?? []).length === 0) parts.push(t("the listing has no picture"));
  if (warning) parts.push(warning);
  return { summary: parts.join(", "), changed: outcome.written > 0 || outcome.edges > 0 || outcome.pending !== null, mismatch };
}
