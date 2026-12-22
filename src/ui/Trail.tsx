/** Where a person has walked to in the folders, each step a way back. */

import { Breadcrumbs } from "@primer/react";

import { t } from "../i18n/index.js";

export interface TrailProps {
  /** What the first step is called. */
  readonly root?: string;
  /** Folder names from the root down. */
  readonly steps: readonly string[];
  /** Go to this many steps deep: 0 is the root. */
  readonly onStep: (depth: number) => void;
}

export function Trail({ root = t("Library root"), steps, onStep }: TrailProps): React.JSX.Element {
  const step = (name: string, depth: number): React.JSX.Element => (
    <Breadcrumbs.Item
      key={depth}
      href="#"
      selected={depth === steps.length}
      onClick={(event: React.MouseEvent) => {
        event.preventDefault();
        onStep(depth);
      }}
    >
      {name}
    </Breadcrumbs.Item>
  );
  return <Breadcrumbs>{[step(root, 0), ...steps.map((name, index) => step(name, index + 1))]}</Breadcrumbs>;
}
