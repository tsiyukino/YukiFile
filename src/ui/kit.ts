/**
 * The pieces a plugin builds its screens from.
 *
 * What an installed plugin finds under `ui`, and what a built-in one imports,
 * so a page a plugin draws looks like the rest of the window and follows its
 * theme. `docs/reference/plugin-sdk.md` lists them; taking one away breaks
 * whoever used it, so this is a contract and not a convenience.
 */

import * as React from "react";
import {
  ActionList,
  Button,
  Checkbox,
  CounterLabel,
  Dialog,
  FormControl,
  Heading,
  IconButton,
  Label,
  Link,
  SegmentedControl,
  Select,
  Spinner,
  Stack,
  Text,
  Textarea,
  TextInput,
  Token,
} from "@primer/react";
import { Blankslate, InlineMessage } from "@primer/react/experimental";

import { label, t } from "../i18n/index.js";
import { CardGrid, Picture } from "./Card.js";
import { PageHead } from "./PageHead.js";
import { sizeInWords } from "./words.js";

export const ui = {
  ActionList,
  Blankslate,
  Button,
  CardGrid,
  Checkbox,
  CounterLabel,
  Dialog,
  FormControl,
  Heading,
  IconButton,
  InlineMessage,
  Label,
  Link,
  PageHead,
  Picture,
  SegmentedControl,
  Select,
  Spinner,
  Stack,
  Text,
  Textarea,
  TextInput,
  Token,
} as const;

/** What `sdk.js` reads. Set before any installed plugin is imported. */
export function offerKit(): void {
  Object.assign(globalThis, { yukifile: { React, ui, t, label, sizeInWords } });
}
