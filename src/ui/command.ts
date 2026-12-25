/**
 * Something a person can do, wherever it is offered.
 *
 * The same thing turns up in a menu, on a right click, on an object's page
 * and in the command palette. Each of those draws a list of these, so an
 * action written once is in all of them.
 */

import type { Icon } from "@primer/octicons-react";

export interface Command {
  /** Unique within one list. */
  readonly key: string;
  readonly label: string;
  /** What it does or where it came from, when the label is not enough. */
  readonly detail?: string | undefined;
  /** A sentence more, where there is room for one. */
  readonly about?: string | undefined;
  readonly icon: Icon;
  /** Commands of one group are drawn together, a divider between groups. */
  readonly group: string;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly run: () => void;
}

/** Commands in their groups, in the order the groups first appear. */
export function grouped(commands: readonly Command[]): Command[][] {
  const groups = new Map<string, Command[]>();
  for (const command of commands) {
    const held = groups.get(command.group);
    if (held) held.push(command);
    else groups.set(command.group, [command]);
  }
  return [...groups.values()];
}

/** Something to tell the person, above the page. */
export interface Report {
  readonly tone: "info" | "success" | "warning" | "critical";
  readonly title: string;
  readonly detail?: string | undefined;
  /**
   * What kind of deed this tells of, `file.` or `objects.edge.add`, when it is
   * one a person may want to take back.
   */
  readonly undo?: string | undefined;
  /** One thing to do about it, beside the words. */
  readonly action?: { readonly label: string; readonly run: () => void } | undefined;
}

/** Where a right click landed. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A context menu handler that says where, instead of the browser's own menu. */
export function menuAt(onMenu: ((at: Point) => void) | undefined): React.MouseEventHandler | undefined {
  return (
    onMenu &&
    ((event) => {
      event.preventDefault();
      onMenu({ x: event.clientX, y: event.clientY });
    })
  );
}
