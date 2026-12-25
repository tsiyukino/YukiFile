/**
 * The menu on an object in the grid.
 *
 * What can be done depends on what the object carries, which a card does not
 * know, so the object is read when the menu is asked for.
 */

import { ChecklistIcon, HeartFillIcon, HeartIcon, InfoIcon } from "@primer/octicons-react";
import { useState } from "react";

import { t } from "../i18n/index.js";
import type { ObjectId, Summary } from "../plugin-host/commands.js";
import type { Command, Point } from "./command.js";
import { isFavouriteObject, setFavourite } from "./favourite.js";
import { lookCommands } from "./fileWork.js";
import { titleOf } from "./grid.js";
import { keyOf } from "./look.js";
import { ContextMenu } from "./Menu.js";
import { fileCommands, pluginCommands, type ObjectWork } from "./objectWork.js";
import { describe } from "./problem.js";

interface Open {
  readonly at: Point;
  readonly name: string;
  readonly commands: readonly Command[];
}

export function useObjectMenu(
  work: ObjectWork,
  { onOpen, onSelect }: { readonly onOpen: (id: ObjectId) => void; readonly onSelect: (id: ObjectId) => void },
): { readonly menu: (summary: Summary, at: Point) => void; readonly element: React.JSX.Element | null } {
  const [open, setOpen] = useState<Open | undefined>(undefined);

  const menu = (summary: Summary, at: Point): void => {
    const name = titleOf(summary);
    work.api
      .objectFlat(summary.id)
      .then((object) =>
        setOpen({
          at,
          name,
          commands: [
            ...lookCommands(work, keyOf({ of: "object", id: summary.id })).map((command) => ({ ...command, group: "page" })),
            { key: "page", group: "page", label: t("Open its page"), icon: InfoIcon, run: () => onOpen(summary.id) },
            {
              key: "favourite",
              group: "page",
              label: isFavouriteObject(object) ? t("Take out of favourites") : t("Add to favourites"),
              icon: isFavouriteObject(object) ? HeartFillIcon : HeartIcon,
              run: () => void setFavourite(work, [summary.id], !isFavouriteObject(object)),
            },
            { key: "select", group: "page", label: t("Select"), icon: ChecklistIcon, run: () => onSelect(summary.id) },
            ...pluginCommands(object, work),
            ...fileCommands(object, name, work),
          ],
        }),
      )
      .catch((error: unknown) =>
        work.onReport({ tone: "critical", title: t("{name} could not be opened", { name }), detail: describe(error) }),
      );
  };

  return {
    menu,
    element: open ? (
      <ContextMenu at={open.at} label={open.name} commands={open.commands} onClose={() => setOpen(undefined)} />
    ) : null,
  };
}
