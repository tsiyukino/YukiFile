/**
 * A list of commands as a menu, hung from a button or from the pointer.
 *
 * Both are Primer's own menu, so arrow keys, typing a first letter and
 * Escape behave the same in each.
 */

import { ActionList, ActionMenu, IconButton } from "@primer/react";
import type { Icon } from "@primer/octicons-react";
import { Fragment, useRef } from "react";

import { grouped, type Command, type Point } from "./command.js";

/** The commands in their groups. */
export function CommandList({ commands }: { readonly commands: readonly Command[] }): React.JSX.Element {
  return (
    <ActionList>
      {grouped(commands).map((group, index) => (
        <Fragment key={group[0]?.group}>
          {index > 0 && <ActionList.Divider />}
          {group.map((command) => (
            <ActionList.Item
              key={command.key}
              variant={command.danger ? "danger" : "default"}
              disabled={command.disabled ?? false}
              onSelect={command.run}
            >
              <ActionList.LeadingVisual>
                <command.icon />
              </ActionList.LeadingVisual>
              {command.label}
              {command.detail && <ActionList.Description variant="block">{command.detail}</ActionList.Description>}
            </ActionList.Item>
          ))}
        </Fragment>
      ))}
    </ActionList>
  );
}

/** A button that opens the commands. With an `icon`, only that is drawn and the words are its name. */
export function CommandMenu({
  children,
  commands,
  icon,
  size = "medium",
}: {
  readonly children: string;
  readonly commands: readonly Command[];
  readonly icon?: Icon;
  readonly size?: "small" | "medium";
}): React.JSX.Element {
  return (
    <ActionMenu>
      {icon ? (
        <ActionMenu.Anchor>
          <IconButton icon={icon} aria-label={children} />
        </ActionMenu.Anchor>
      ) : (
        <ActionMenu.Button size={size}>{children}</ActionMenu.Button>
      )}
      <ActionMenu.Overlay width="medium" align="end">
        <CommandList commands={commands} />
      </ActionMenu.Overlay>
    </ActionMenu>
  );
}

/**
 * The commands at the pointer.
 *
 * Primer hangs a menu from an element, so there is one: nothing to see, a
 * pixel large, where the click was.
 */
export function ContextMenu({
  at,
  label,
  commands,
  onClose,
}: {
  readonly at: Point;
  readonly label: string;
  readonly commands: readonly Command[];
  readonly onClose: () => void;
}): React.JSX.Element {
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <>
      <span
        ref={anchor}
        aria-hidden="true"
        style={{ position: "fixed", left: at.x, top: at.y, width: 1, height: 1, pointerEvents: "none" }}
      />
      <ActionMenu open anchorRef={anchor} onOpenChange={(open) => !open && onClose()}>
        <ActionMenu.Overlay width="medium" aria-label={label}>
          <CommandList commands={commands} />
        </ActionMenu.Overlay>
      </ActionMenu>
    </>
  );
}
