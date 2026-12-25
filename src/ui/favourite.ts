/**
 * What a person marked as a favourite.
 *
 * A bare field like `title`: the person's own word about an object, which no
 * plugin owns. Being a field, it is filtered by, set on many at once, undone
 * and exported with everything else, and none of those had to learn of it.
 * The window draws it as a heart, so it is left out wherever fields are
 * listed as rows.
 */

import type { AppApi, FlatObject, ObjectId, Summary } from "../plugin-host/commands.js";
import { t, tn } from "../i18n/index.js";
import type { Report } from "./command.js";
import { FAVOURITE, onlyField, type Narrowing } from "./filters.js";
import { describe } from "./problem.js";

/** What the field holds when it is one. Anything else, and nothing, is not. */
const YES = "yes";

export const FAVOURITES: Narrowing = onlyField(FAVOURITE, YES);

export function isFavourite(row: Pick<Summary, "facets">): boolean {
  return row.facets?.[FAVOURITE] === YES;
}

export function isFavouriteObject(object: Pick<FlatObject, "shared">): boolean {
  return object.shared[FAVOURITE]?.[0]?.value === YES;
}

/** Mark or unmark, and say so with the way back. */
export function setFavourite(
  work: { readonly app: Pick<AppApi, "objectsFieldSet">; readonly onReport: (report: Report) => void; readonly onChanged: () => void },
  ids: readonly ObjectId[],
  on: boolean,
): Promise<void> {
  return work.app
    .objectsFieldSet(ids, FAVOURITE, on ? YES : "")
    .then(({ changed }) => {
      if (changed === 0) return;
      work.onReport({
        tone: "success",
        title: on
          ? tn(changed, "Added to favourites", "Added {n} to favourites")
          : tn(changed, "Taken out of favourites", "Took {n} out of favourites"),
        undo: "objects.field.set",
      });
      work.onChanged();
    })
    .catch((error: unknown) => work.onReport({ tone: "critical", title: t("Nothing was changed"), detail: describe(error) }));
}
