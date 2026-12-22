/**
 * Asking a question and waiting for the answer.
 *
 * Renaming, moving, deleting: each is a line of work that stops for a
 * question. Written as state in every component that asks, the question ends
 * up far from the work; written as a promise, the two read in order:
 *
 *     const name = await ask.text({ title: "Rename", ... });
 *     if (name !== undefined) await app.fileRename(path, name);
 *
 * One hook at the top of the window owns the dialog on screen, so only one
 * question is ever open.
 */

import { ConfirmationDialog, Dialog, FormControl, Stack, TextInput } from "@primer/react";
import { useMemo, useRef, useState } from "react";

import { t } from "../i18n/index.js";
import type { Api } from "../plugin-host/commands.js";
import { FolderPicker } from "./FolderPicker.js";

export interface Confirmation {
  readonly title: string;
  readonly body: React.ReactNode;
  /** The word on the button that goes ahead. */
  readonly action: string;
  readonly danger?: boolean;
}

export interface TextQuestion {
  readonly title: string;
  readonly label: string;
  readonly value?: string;
  readonly help?: string;
  readonly action: string;
}

export interface FolderQuestion {
  readonly title: string;
  /** The word on the button, given the folder chosen: "Move here". */
  readonly action: string;
}

export interface Ask {
  readonly confirm: (question: Confirmation) => Promise<boolean>;
  /** The text as typed, trimmed and not empty, or `undefined` for never mind. */
  readonly text: (question: TextQuestion) => Promise<string | undefined>;
  /** A folder in the library by its path, `""` for the root. */
  readonly folder: (question: FolderQuestion) => Promise<string | undefined>;
}

type Open =
  | { readonly kind: "confirm"; readonly question: Confirmation; readonly settle: (answer: boolean) => void }
  | { readonly kind: "text"; readonly question: TextQuestion; readonly settle: (answer: string | undefined) => void }
  | { readonly kind: "folder"; readonly question: FolderQuestion; readonly settle: (answer: string | undefined) => void };

/** The way to ask, and the element that draws what is being asked. */
export function useAsk(api: Api): { readonly ask: Ask; readonly element: React.JSX.Element | null } {
  const [open, setOpen] = useState<Open | undefined>(undefined);

  const ask = useMemo<Ask>(
    () => ({
      confirm: (question) =>
        new Promise((resolve) => setOpen({ kind: "confirm", question, settle: resolve })),
      text: (question) => new Promise((resolve) => setOpen({ kind: "text", question, settle: resolve })),
      folder: (question) => new Promise((resolve) => setOpen({ kind: "folder", question, settle: resolve })),
    }),
    [],
  );

  if (!open) return { ask, element: null };

  if (open.kind === "confirm") {
    return {
      ask,
      element: (
        <ConfirmationDialog
          title={open.question.title}
          confirmButtonContent={open.question.action}
          cancelButtonContent={t("Cancel")}
          confirmButtonType={open.question.danger ? "danger" : "primary"}
          onClose={(gesture) => {
            setOpen(undefined);
            open.settle(gesture === "confirm");
          }}
        >
          {open.question.body}
        </ConfirmationDialog>
      ),
    };
  }
  const answered = (answer: string | undefined): void => {
    setOpen(undefined);
    open.settle(answer);
  };
  return {
    ask,
    element:
      open.kind === "text" ? (
        <TextDialog key={open.question.title} question={open.question} onAnswer={answered} />
      ) : (
        <FolderPicker api={api} title={open.question.title} action={open.question.action} onAnswer={answered} />
      ),
  };
}

function TextDialog({
  question,
  onAnswer,
}: {
  readonly question: TextQuestion;
  readonly onAnswer: (answer: string | undefined) => void;
}): React.JSX.Element {
  const [value, setValue] = useState(question.value ?? "");
  // The dialog gives focus to its close button unless told otherwise.
  const input = useRef<HTMLInputElement>(null);
  const answer = value.trim();
  const settle = (): void => {
    if (answer !== "") onAnswer(answer);
  };
  return (
    <Dialog
      title={question.title}
      width="medium"
      initialFocusRef={input}
      onClose={() => onAnswer(undefined)}
      footerButtons={[
        { buttonType: "default", content: t("Cancel"), onClick: () => onAnswer(undefined) },
        { buttonType: "primary", content: question.action, onClick: settle, disabled: answer === "" },
      ]}
    >
      <Stack>
        <FormControl>
          <FormControl.Label>{question.label}</FormControl.Label>
          <TextInput
            block
            ref={input}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            // A name is edited more often than replaced, and its extension
            // hardly ever: what is selected is what is likely to change.
            onFocus={(event) => {
              const dot = event.target.value.lastIndexOf(".");
              event.target.setSelectionRange(0, dot > 0 ? dot : event.target.value.length);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) settle();
            }}
          />
          {question.help && <FormControl.Caption>{question.help}</FormControl.Caption>}
        </FormControl>
      </Stack>
    </Dialog>
  );
}
