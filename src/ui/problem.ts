/**
 * A thrown value in words.
 *
 * The bridge refuses with a tagged object — `{ kind, detail }` — and
 * everything else throws whatever it throws. Both end up on a screen, and a
 * screen cannot show an object.
 *
 * Kept apart from the shell because the add flow and the forget button say
 * what went wrong too, and importing the shell for one function would make
 * the shell depend on the screens it draws.
 */

import { t } from "../i18n/index.js";

/** The shape the bridge's refusals arrive in. */
interface Refusal {
  readonly kind: string;
  readonly detail?: unknown;
}

function isRefusal(error: unknown): error is Refusal {
  return typeof error === "object" && error !== null && "kind" in error;
}

/**
 * What each refusal says, `{detail}` being what the bridge sent with it.
 *
 * Functions so each is read in the language of the moment it is shown.
 */
const REFUSALS: Readonly<Record<string, (detail: string) => string>> = {
  path_taken: (detail) => t("Another object already sits at {detail}", { detail }),
  not_found: (detail) => t("Nothing is at {detail} any more", { detail }),
  not_changed: (detail) => t("Nothing was changed: {detail}", { detail }),
  unreadable: (detail) => t("{detail} could not be read", { detail }),
  outside_library: (detail) => t("{detail} is outside the library", { detail }),
  not_an_archive: (detail) => t("That is not an archive Yukifile can read: {detail}", { detail }),
  locked: (detail) => t("{detail} is locked with a password", { detail }),
  no_such_object: () => t("The library no longer holds that object"),
  changed_since: () => t("Something changed what it touched since, and undoing it would lose that"),
  already_applied: () => t("This set was already applied; its entries are the record of what was decided"),
  storage: (detail) => t("The library's own file could not be read: {detail}", { detail }),
  bad_request: (detail) => detail,
};

/** A thrown value in words, whatever shape it arrived in. */
export function describe(error: unknown): string {
  if (isRefusal(error)) {
    if (error.kind === "stale") return staleInWords(error.detail);
    const say = REFUSALS[error.kind];
    if (say && error.detail !== undefined) return say(String(error.detail));
    return t("Refused: {kind}", { kind: error.kind });
  }
  return error instanceof Error ? error.message : String(error);
}

/** What a stale refusal carries. */
export interface Stale {
  readonly object: string;
  readonly field: string;
  readonly expected: string | null;
  readonly found: string | null;
}

/** The detail of a `stale` refusal, if it is one. */
export function staleDetail(error: unknown): Stale | undefined {
  if (!isRefusal(error) || error.kind !== "stale") return undefined;
  const detail = error.detail;
  if (typeof detail !== "object" || detail === null) return undefined;
  if (!("field" in detail) || !("object" in detail)) return undefined;
  return detail as Stale;
}

/**
 * A field that moved, in words.
 *
 * Says what the proposal was built against and what is there now, because the
 * person reading it has to decide which of the two to keep, and cannot from
 * "something changed".
 */
function staleInWords(detail: unknown): string {
  const stale = staleDetail({ kind: "stale", detail });
  if (!stale) return t("A field changed since this set was proposed");
  const quoted = (value: string | null): string => (value === null ? t("empty") : `"${value}"`);
  return t("{field} changed since this was proposed: it was {was} and is now {now}", {
    field: stale.field,
    was: quoted(stale.expected),
    now: quoted(stale.found),
  });
}
