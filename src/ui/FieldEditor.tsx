/**
 * One field, read until a person wants to write.
 *
 * Shows the value; a pencil turns it into a box with Save and Cancel, and
 * Clear when the person has a value of their own to take back. Used for the
 * shared fields a page draws itself and for the fields inside a region, with
 * the caller deciding which stored path the value goes to.
 *
 * # Two values, not one
 *
 * `shown` is what the page displays — for a shared field that may be a shop's
 * title. `own` is what the person themselves wrote, if anything. Editing
 * starts from `shown`, because that is what they are looking at; Clear is
 * offered only when `own` exists, because clearing a shop's value is not a
 * thing a person can do from here, and a button that does nothing is worse
 * than none.
 */

import { Button, FormControl, IconButton, Stack, TextInput } from "@primer/react";
import { InlineMessage } from "@primer/react/experimental";
import { PencilIcon, PlusIcon } from "@primer/octicons-react";
import { useState } from "react";

import { label, t, word } from "../i18n/index.js";
import { describe } from "./problem.js";

export interface FieldEditorProps {
  /** The field, as it is stored: `price`. */
  readonly name: string;
  /**
   * How the value reads when it is not being edited, when plain text is not
   * enough: a shared field draws its sources, a facet value is a link.
   */
  readonly display?: React.ReactNode;
  /** What is displayed. Undefined for an empty field. */
  readonly shown: string | undefined;
  /** The person's own value for the field, if they wrote one. */
  readonly own: string | undefined;
  /** Write the value. Empty clears. */
  readonly onSave: (value: string) => Promise<void>;
  /** Open in the editing state, as when a pencil elsewhere opened it. */
  readonly startOpen?: boolean;
  /** Editing ended, saved or not. */
  readonly onClose?: () => void;
}

export function FieldEditor({ name, display, shown, own, onSave, startOpen = false, onClose }: FieldEditorProps): React.JSX.Element {
  const [editing, setEditingState] = useState(startOpen);
  const [draft, setDraft] = useState(startOpen ? (shown ?? "") : "");
  const setEditing = (next: boolean): void => {
    setEditingState(next);
    if (!next) onClose?.();
  };
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  const begin = (): void => {
    setDraft(shown ?? "");
    setProblem(undefined);
    setEditing(true);
  };

  const save = (value: string): void => {
    setWorking(true);
    setProblem(undefined);
    onSave(value)
      .then(() => setEditing(false))
      .catch((error: unknown) => setProblem(describe(error)))
      .finally(() => setWorking(false));
  };

  if (!editing) {
    // A row: the name, the value, and a pencil. Rows stack into the field
    // list on the object page and line up, because every row is the same
    // three columns.
    return (
      <div className="yk-field">
        <span className="yk-field-label">{label(name)}</span>
        <span className="yk-field-value">
          {display ?? shown ?? <span className="yk-muted">{t("empty")}</span>}
        </span>
        <IconButton
          icon={PencilIcon}
          aria-label={t("Edit {field}", { field: word(name) })}
          size="small"
          variant="invisible"
          onClick={begin}
        />
      </div>
    );
  }

  return (
    <Stack gap="condensed" className="yk-field-editing">
      <FormControl>
        <FormControl.Label>{label(name)}</FormControl.Label>
        <TextInput
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) save(draft);
            if (event.key === "Escape") setEditing(false);
          }}
          // Opened by a click on the pencil: the box is where the person is
          // about to type.
          autoFocus
          block
        />
      </FormControl>
      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}
      <Stack direction="horizontal" gap="condensed">
        <Button variant="primary" size="small" disabled={working} onClick={() => save(draft)}>
          {t("Save")}
        </Button>
        <Button size="small" disabled={working} onClick={() => setEditing(false)}>
          {t("Cancel")}
        </Button>
        {own !== undefined && (
          <Button size="small" variant="danger" disabled={working} onClick={() => save("")}>
            {t("Clear")}
          </Button>
        )}
      </Stack>
    </Stack>
  );
}

export interface NewFieldProps {
  /** Write a new field. Refused names never reach it. */
  readonly onAdd: (name: string, value: string) => Promise<void>;
  /** Whether a typed name is one. */
  readonly isName: (name: string) => boolean;
}

/**
 * A name and a value, for a field that does not exist yet.
 *
 * The generic escape hatch: a plugin's form is the right way to fill a region
 * in, and until a plugin has one, this is how a person records a category on
 * a thing they are looking at.
 */
export function NewField({ onAdd, isName }: NewFieldProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  if (!open) {
    return (
      <div>
        <Button size="small" variant="invisible" leadingVisual={PlusIcon} onClick={() => setOpen(true)}>
          {t("Add field")}
        </Button>
      </div>
    );
  }

  const add = (): void => {
    if (!isName(name)) {
      setProblem(t("A field needs a name with no spaces, / or #"));
      return;
    }
    setWorking(true);
    setProblem(undefined);
    onAdd(name, value)
      .then(() => {
        setOpen(false);
        setName("");
        setValue("");
      })
      .catch((error: unknown) => setProblem(describe(error)))
      .finally(() => setWorking(false));
  };

  return (
    <Stack gap="condensed">
      <Stack direction="horizontal" gap="condensed">
        <FormControl>
          <FormControl.Label>{t("Field")}</FormControl.Label>
          <TextInput value={name} onChange={(event) => setName(event.target.value)} />
        </FormControl>
        <FormControl>
          <FormControl.Label>{t("Value")}</FormControl.Label>
          <TextInput value={value} onChange={(event) => setValue(event.target.value)} />
        </FormControl>
      </Stack>
      {problem && <InlineMessage variant="warning">{problem}</InlineMessage>}
      <Stack direction="horizontal" gap="condensed">
        <Button variant="primary" size="small" disabled={working} onClick={add}>
          {t("Add")}
        </Button>
        <Button size="small" disabled={working} onClick={() => setOpen(false)}>
          {t("Cancel")}
        </Button>
      </Stack>
    </Stack>
  );
}
