/**
 * One property instance's region.
 *
 * The core places the region; the plugin scoped to that property draws inside
 * it. That is the whole of the arbitration reaching a screen — a plugin never
 * said where it wanted to be, only which property it belongs to.
 *
 * A region holds two things: the fields that plugin keeps to itself, and
 * whatever panels are scoped to the property. Both can be empty, and a region
 * with neither still renders its heading, because an object carrying `booth#1`
 * carries it whether or not anything has filled it in.
 */

import { InlineMessage } from "@primer/react/experimental";
import { Button, ConfirmationDialog, Heading, Link, Text } from "@primer/react";
import { useState } from "react";

import { label, t, word } from "../i18n/index.js";
import type { Api, ObjectId, Region } from "../plugin-host/commands.js";
import type { Panel } from "../plugin-host/panel.js";
import type { Press } from "../plugin-host/press.js";
import { isFieldName } from "./edit.js";
import { FieldEditor, NewField } from "./FieldEditor.js";
import { Guard } from "./Guard.js";
import { describe } from "./problem.js";

/** A panel that belongs in this region, once resolved. */
export interface ResolvedPanel {
  readonly plugin: string;
  /** The component, or `undefined` when its module did not load. */
  readonly component: Panel | undefined;
}

export interface PropertyRegionProps {
  readonly api: Api;
  readonly objectId: ObjectId;
  readonly region: Region;
  readonly panels: readonly ResolvedPanel[];
  /**
   * How many instances of this property the object carries.
   *
   * Only used for the heading. Passed in because the answer depends on the
   * whole object, and a region cannot see its siblings.
   */
  readonly instancesOfProperty: number;
  /**
   * Write one of this region's fields, by bare name. Absent, the region is
   * read-only. The page spells the stored path; the region knows only names.
   */
  readonly onSet?: ((name: string, value: string) => Promise<void>) | undefined;
  /** What one plugin's panel may borrow inside a click. */
  readonly pressOf?: ((plugin: string) => Press | undefined) | undefined;
  /** A panel changed the library; whoever owns it should re-read. */
  readonly onChanged?: (() => void) | undefined;
  /**
   * Fields the sidebar filters by. Their values are drawn as links that
   * narrow the grid to everything sharing the value.
   */
  readonly facets?: readonly string[] | undefined;
  /** A facet value was followed. */
  readonly onField?: ((name: string, value: string) => void) | undefined;
  /**
   * Clear everything this property instance says about the object, its own
   * fields and its shares of the common ones. Absent when it says nothing or
   * the page cannot write.
   */
  readonly onClearAll?: (() => Promise<void>) | undefined;
}

export function PropertyRegion({
  api,
  objectId,
  region,
  panels,
  instancesOfProperty,
  onSet,
  pressOf,
  onChanged,
  facets,
  onField,
  onClearAll,
}: PropertyRegionProps): React.JSX.Element {
  const [clearing, setClearing] = useState(false);
  const fields = Object.entries(region.fields);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const title = regionTitle(region, instancesOfProperty);

  // A facet value reads as a link to everything else showing it: the
  // category on a product page is the quickest way to the rest of the shelf.
  const display = (name: string, value: string): React.ReactNode =>
    onField && facets?.includes(name) && value !== "" ? (
      <Link as="button" onClick={() => onField(name, value)}>
        {word(value)}
      </Link>
    ) : undefined;

  const empty = fields.length === 0 && panels.length === 0 && !onSet;

  return (
    <section className="yk-region">
      <header className="yk-region-head">
        <Heading as="h2" variant="small">
          {title}
        </Heading>
        {onClearAll && (
          <Button size="small" variant="invisible" onClick={() => setClearing(true)}>
            {t("Clear")}
          </Button>
        )}
        {clearing && onClearAll && (
          <ConfirmationDialog
            title={t("Clear what {source} says?", { source: title })}
            confirmButtonContent={t("Clear")}
            cancelButtonContent={t("Cancel")}
            confirmButtonType="danger"
            onClose={(gesture) => {
              setClearing(false);
              if (gesture === "confirm") {
                onClearAll()
                  .then(() => onChanged?.())
                  .catch((error: unknown) => setProblem(describe(error)));
              }
            }}
          >
            {t(
              "Every value {source} recorded on this object is cleared: its own fields, and the title, price, picture or anything else it supplied. What you typed yourself, and what other sources say, stay. This is how a wrong fetch is undone.",
              { source: title },
            )}
          </ConfirmationDialog>
        )}
      </header>

      {problem && <InlineMessage variant="critical">{problem}</InlineMessage>}

      <div className="yk-region-body">
        {fields.length > 0 && !onSet && (
          <div className="yk-fields">
            {fields.map(([name, value]) => (
              <div className="yk-field" key={name}>
                <span className="yk-field-label">{label(name)}</span>
                <span className="yk-field-value">{display(name, value) ?? value}</span>
              </div>
            ))}
          </div>
        )}

        {onSet && (
          <div className="yk-fields">
            {fields.map(([name, value]) => (
              <FieldEditor
                key={name}
                name={name}
                display={display(name, value)}
                shown={value}
                own={value}
                onSave={(next) => onSet(name, next)}
              />
            ))}
            <NewField isName={isFieldName} onAdd={onSet} />
          </div>
        )}

        {panels.map(({ plugin, component: Panel }) =>
          Panel ? (
            <div className="yk-panel" key={plugin}>
              <Guard name={plugin}>
                <Panel
                  api={api}
                  objectId={objectId}
                  property={region.property}
                  instance={region.instance}
                  press={pressOf?.(plugin)}
                  onChanged={onChanged}
                />
              </Guard>
            </div>
          ) : (
            <InlineMessage key={plugin} variant="warning">
              {t("{plugin} could not be loaded", { plugin })}
            </InlineMessage>
          ),
        )}

        {empty && <Text size="small" className="yk-muted">{t("Nothing recorded under this yet.")}</Text>}
      </div>
    </section>
  );
}

/**
 * What a region is called.
 *
 * The instance counter appears only when the object carries that property more
 * than once. On a single Booth listing `#1` is noise; on two listings the
 * number is the only thing telling them apart, and showing it on one but not
 * the other would be worse than showing neither.
 *
 * That decision needs every region on the object, not just this one, so the
 * count is passed in rather than guessed from the instance number.
 */
export function regionTitle(region: Region, instancesOfProperty: number): string {
  const name = label(region.property);
  return instancesOfProperty > 1 ? `${name} #${region.instance}` : name;
}
