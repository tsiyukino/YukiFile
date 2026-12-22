/**
 * Choosing an object by typing its name.
 */

import { ActionList, TextInput } from "@primer/react";
import { SearchIcon } from "@primer/octicons-react";
import { useState } from "react";

import { t } from "../i18n/index.js";
import type { Api, ObjectId, Summary } from "../plugin-host/commands.js";
import { titleOf } from "./grid.js";
import { useFoundObjects } from "./search.js";

const SHOWN = 12;

export interface ObjectPickerProps {
  readonly api: Api;
  /** Objects not worth offering: the one being linked from. */
  readonly without: ReadonlySet<ObjectId>;
  readonly onPick: (object: Summary) => void;
}

export function ObjectPicker({ api, without, onPick }: ObjectPickerProps): React.JSX.Element {
  const [typed, setTyped] = useState("");
  const found = useFoundObjects(api, typed, SHOWN).filter((row) => !without.has(row.id));
  return (
    <div className="yk-term-picker">
      <TextInput
        block
        leadingVisual={SearchIcon}
        aria-label={t("Find an object to link")}
        placeholder={t("Find an object to link")}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      {found.length > 0 && (
        <div className="yk-term-pick">
          <ActionList variant="inset">
            {found.map((row) => (
              <ActionList.Item
                key={row.id}
                onSelect={() => {
                  setTyped("");
                  onPick(row);
                }}
              >
                {titleOf(row)}
                {row.path && <ActionList.Description truncate>{row.path}</ActionList.Description>}
              </ActionList.Item>
            ))}
          </ActionList>
        </div>
      )}
    </div>
  );
}
