/**
 * Where a plugin's drawing stops if it fails.
 *
 * React takes down everything above a component that throws while drawing, up
 * to the nearest of these. Without one, a plugin with a mistake in it takes
 * the window with it, and the person cannot even reach the switch that turns
 * the plugin off.
 */

import { InlineMessage } from "@primer/react/experimental";
import { Component, type ReactNode } from "react";

import { t } from "../i18n/index.js";
import { describe } from "./problem.js";

export interface GuardProps {
  /** Whose drawing it is, as a person knows it. */
  readonly name: string;
  readonly children: ReactNode;
}

export class Guard extends Component<GuardProps, { readonly problem?: unknown }> {
  override state: { readonly problem?: unknown } = {};

  static getDerivedStateFromError(problem: unknown): { readonly problem: unknown } {
    return { problem: problem ?? "" };
  }

  override render(): ReactNode {
    const { problem } = this.state;
    if (problem === undefined) return this.props.children;
    return (
      <InlineMessage variant="critical">
        {t("{plugin} could not draw this", { plugin: this.props.name })}: {describe(problem)}
      </InlineMessage>
    );
  }
}
