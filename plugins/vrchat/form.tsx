/**
 * The second step, when somebody says a new object is a VRChat asset.
 *
 * A category and a vendor. The category is offered from the ones the seed
 * library settled on and accepts anything; the vendor is free text, because
 * `vrc-lessons.md` is clear that guessing one from a filename is a mistake
 * and the package reader's folders are a hint for the person, not an answer.
 */

import { Button, FormControl, Stack, TextInput } from "@primer/react";
import { useState } from "react";

import { label, t } from "../../src/i18n/index.js";
import type { FormProps } from "../../src/plugin-host/panel.js";
import { CATEGORIES, categorySuggestedBy, vrchatFields } from "./vrchat.js";

export default function VrchatForm({ paths, initial, onDone }: FormProps): React.JSX.Element {
  // When the folder a thing sits in is spelled like a category, the person
  // filed it there and that is the honest default. `.LAPWING/` is not one.
  const suggested = paths[0] ? categorySuggestedBy(paths[0].path) ?? "" : "";

  const [category, setCategory] = useState(initial["category"] ?? suggested);
  const [vendor, setVendor] = useState(initial["vendor"] ?? "");

  return (
    <Stack gap="condensed">
      <FormControl>
        <FormControl.Label>{t("Category")}</FormControl.Label>
        <TextInput
          list="vrchat-categories"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          block
        />
        <datalist id="vrchat-categories">
          {CATEGORIES.map((name) => (
            <option key={name} value={name}>
              {label(name)}
            </option>
          ))}
        </datalist>
      </FormControl>

      <FormControl>
        <FormControl.Label>{t("Vendor")}</FormControl.Label>
        <TextInput value={vendor} onChange={(event) => setVendor(event.target.value)} block />
        <FormControl.Caption>
          {t("The shop or author.")}
        </FormControl.Caption>
      </FormControl>

      <Stack direction="horizontal" gap="condensed">
        <Button variant="primary" onClick={() => onDone({ ok: true, values: vrchatFields({ category, vendor }) })}>
          {t("Next")}
        </Button>
      </Stack>
    </Stack>
  );
}
