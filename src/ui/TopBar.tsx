/**
 * What applies wherever a person is: finding something, what is running,
 * what waits for them, and what can be done to the library.
 */

import { Button, Spinner, TextInput } from "@primer/react";
import { CheckCircleIcon, SearchIcon, XCircleFillIcon } from "@primer/octicons-react";
import type { Ref } from "react";

import { t } from "../i18n/index.js";
import type { Command } from "./command.js";
import { CommandMenu } from "./Menu.js";

export interface TopBarProps {
  readonly search: Ref<HTMLInputElement>;
  readonly typed: string;
  readonly onTyped: (typed: string) => void;
  readonly onPalette: () => void;
  readonly running: string | undefined;
  /** How many change sets wait for a decision. */
  readonly pending: number;
  readonly onReview: () => void;
  readonly commands: readonly Command[];
}

export function TopBar(props: TopBarProps): React.JSX.Element {
  const { search, typed, onTyped, onPalette, running, pending, onReview, commands } = props;
  return (
    <header className="yk-header">
      <div className="yk-search">
        <TextInput
          ref={search}
          block
          leadingVisual={SearchIcon}
          placeholder={t("Search the library")}
          aria-label={t("Search the library")}
          value={typed}
          onChange={(event) => onTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            onTyped("");
            event.currentTarget.blur();
          }}
          {...(typed === ""
            ? { trailingVisual: () => <kbd className="yk-key">/</kbd> }
            : {
                trailingAction: (
                  <TextInput.Action aria-label={t("Clear the search")} icon={XCircleFillIcon} onClick={() => onTyped("")} />
                ),
              })}
        />
      </div>
      <button type="button" className="yk-palette-open" onClick={onPalette}>
        {t("Find anything")}
        <kbd className="yk-key">Ctrl K</kbd>
      </button>
      <div className="yk-header-end">
        {running && (
          <span className="yk-auto" role="status">
            <Spinner size="small" />
            {running}
          </span>
        )}
        {pending > 0 && (
          <Button leadingVisual={CheckCircleIcon} count={pending} onClick={onReview}>
            {t("Review")}
          </Button>
        )}
        <CommandMenu commands={commands}>{t("Actions")}</CommandMenu>
      </div>
    </header>
  );
}
