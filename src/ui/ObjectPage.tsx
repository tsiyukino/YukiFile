/**
 * The framework's object page.
 *
 * Drawn for every object, and replaced by nothing in v1: layout ownership is
 * deferred (`2026-09-02_v1-scope-revised.md`), so this is what a person sees
 * whatever the object turns out to be.
 *
 * Three things arrive from three places and meet here:
 *
 * - `object.flat` says what the object holds, resolved
 * - `slots.panelsFor` says which panels belong to it, in mount order
 * - `loader.loadAll` says which of those modules actually came back
 *
 * None of that is decided here. The page's own job is layout.
 *
 * # The head says what the thing is; the regions say the rest
 *
 * The top of the page is what a person opened it to see: the cover, the
 * name, what kind of thing it is, the shared fields, the terms it points at
 * (the avatars a product fits), where it sits, and the actions plugins offer
 * on it. Below that, the viewer if a plugin has one, then one region per
 * property instance in mount order, each a plugin's own space. Editing what
 * the object is, what it links to and where it sits is a section of its own
 * at the bottom, closed until wanted: it is how a wrong edge gets fixed, not
 * what anybody opens a product to read.
 *
 * Terms and facet values are links. Following one goes back to the grid
 * narrowed to everything sharing it, which is the question a page about one
 * avatar outfit most often leads to.
 */

import { Blankslate, InlineMessage } from "@primer/react/experimental";
import { Button, Heading, IconButton, Label, Spinner, Stack, Text } from "@primer/react";
import { ChevronDownIcon, ChevronRightIcon, HeartFillIcon, HeartIcon, PencilIcon } from "@primer/octicons-react";
import { useState } from "react";

import { label, pluginName, t, word } from "../i18n/index.js";
import type { Api, AppApi, FlatObject } from "../plugin-host/commands.js";
import type { Loaded } from "../plugin-host/loader.js";
import { pressFor, type Press } from "../plugin-host/press.js";
import { panelsFor, type Mount } from "../plugin-host/slots.js";
import type { Manifest } from "../plugin-host/types.js";
import type { Command } from "./command.js";
import { Cover } from "./Cover.js";
import { fieldPath, isFieldName } from "./edit.js";
import { isFavouriteObject } from "./favourite.js";
import { FieldEditor, NewField } from "./FieldEditor.js";
import { FAVOURITE, facetsOf } from "./filters.js";
import { ObjectEditor } from "./ObjectEditor.js";
import { actsOn, type ObjectAct } from "./objectWork.js";
import { describe } from "./problem.js";
import { PropertyRegion, regionTitle } from "./PropertyRegion.js";
import { clearerFor, instanceCounts, panelsIn, regionsToShow } from "./regions.js";
import { SourceList } from "./SourceList.js";
import { TermLinks } from "./TermLinks.js";
import { Viewer } from "./Viewer.js";
import { fallbackTitle, sizeSuffix } from "./words.js";

/** Fields the page draws itself rather than leaving to a region. */
const HEADLINE = "title";

/** What everything on disk carries. A region for one says nothing by itself. */
const ON_DISK: readonly string[] = ["file", "folder"];

export interface ObjectPageProps {
  readonly api: Api;
  /** The resolved object, or `undefined` while it is being fetched. */
  readonly object: FlatObject | undefined;
  readonly plugins: readonly Manifest[];
  /** What each plugin's modules resolved to, by plugin id. */
  readonly loaded: readonly Loaded[];
  readonly mounts: readonly Mount[];
  /**
   * What the application writes with. Absent, the page is read-only, which
   * is what a panel's tests and a future embedded view want.
   */
  readonly app?: AppApi;
  /** The object changed; whoever owns it should re-read it. */
  readonly onChanged?: () => void;
  /** Its heart was pressed. */
  readonly onFavourite?: (on: boolean) => void;
  /** A term was followed: show everything pointing at it. */
  readonly onTerm?: (vocab: string, term: string) => void;
  /** A facet value was followed: show everything showing it. */
  readonly onField?: (field: string, value: string) => void;
  /** What to do with it first of all, as buttons: open it, show where it is. */
  readonly commands?: readonly Command[];
}

export function ObjectPage({
  api,
  object,
  plugins,
  loaded,
  mounts,
  app,
  onChanged,
  onFavourite,
  onTerm,
  onField,
  commands = [],
}: ObjectPageProps): React.JSX.Element {
  const [editingTitle, setEditingTitle] = useState(false);
  const [editingMore, setEditingMore] = useState(false);
  const [running, setRunning] = useState<string | undefined>(undefined);
  const [said, setSaid] = useState<{ text: string; failed: boolean } | undefined>(undefined);

  if (!object) {
    return <Spinner aria-label={t("Loading the object")} />;
  }

  const writable = app !== undefined && onChanged !== undefined;
  const liked = isFavouriteObject(object);

  // What the object carries, not what has fields: a plugin's panel belongs on
  // an object the moment it carries the property, not once the plugin has
  // already written something under it.
  const contributions = panelsFor(plugins, object.carries, mounts);
  // With nothing in it and nothing drawing in it, a region for what is true
  // of everything on disk is a heading over an empty space on every page.
  const shown = regionsToShow(object).filter(
    (region) =>
      !(ON_DISK.includes(region.property) &&
        Object.keys(region.fields).length === 0 &&
        !contributions.some((c) => c.property === region.property)),
  );
  const counts = instanceCounts(shown);
  const facets = facetsOf(plugins).fields;

  const headline = object.shared[HEADLINE];
  // `cover` is drawn as a picture by `Cover`, not as a path in a row.
  const otherFields = Object.entries(object.shared).filter(([name]) => name !== HEADLINE && name !== "cover" && name !== FAVOURITE);

  // A pin is a value under the reserved `@pin` namespace, written like any
  // other edit; the page only has to say which source it names.
  const pinProps = (name: string): { pinned?: string | undefined; onPin?: ((from: string | null) => void) | undefined } =>
    writable
      ? {
          pinned: object.pins?.[name],
          onPin: (from) => {
            app
              .objectValueSet(object.id, `@pin/${name}`, from ?? "")
              .then(onChanged)
              .catch(() => undefined);
          },
        }
      : {};

  // Writing a shared field writes the bare one, which outranks every source:
  // that is what a person's own value means, and clearing it hands the field
  // back to mount order. The editor starts from what is shown, because that
  // is what they are looking at, and offers Clear only when a bare value is
  // theirs to take back.
  const sharedRow = (name: string, sources: FlatObject["shared"][string]): React.JSX.Element => {
    const value = sources[0]?.value;
    const asLink =
      onField && facets.includes(name) && value !== undefined && sources.length === 1 ? (
        <button type="button" className="yk-link" onClick={() => onField(name, value)}>
          {word(value)}
        </button>
      ) : undefined;
    const display = asLink ?? <SourceList sources={sources} {...pinProps(name)} />;
    if (!writable) {
      return (
        <div className="yk-field" key={name}>
          <span className="yk-field-label">{label(name)}</span>
          <span className="yk-field-value">{display}</span>
        </div>
      );
    }
    return (
      <FieldEditor
        key={name}
        name={name}
        display={display}
        shown={value}
        own={sources.find((source) => source.from === null)?.value}
        onSave={async (next) => {
          await app.objectValueSet(object.id, name, next);
          onChanged();
        }}
      />
    );
  };

  const acts = writable ? actsOn(object, { api, app, plugins, loaded, mounts }) : [];

  const run = (act: ObjectAct): void => {
    setRunning(act.action);
    setSaid(undefined);
    act
      .run()
      .then((outcome) => {
        setSaid({ text: outcome.summary, failed: false });
        if (outcome.changed) onChanged?.();
      })
      .catch((error: unknown) => setSaid({ text: describe(error), failed: true }))
      .finally(() => setRunning(undefined));
  };

  const pressOf = (id: string): Press | undefined => {
    const plugin = plugins.find((candidate) => candidate.id === id);
    return writable && plugin ? pressFor(api, app, plugin.contributes ?? {}) : undefined;
  };

  const title = headline ? (
    <SourceList sources={headline} {...pinProps(HEADLINE)} />
  ) : (
    // A scan finds files before anybody names them, so most objects have no
    // title. The filename is what a person already calls the thing, and
    // showing "Untitled" over a file that plainly has a name is the page
    // refusing to read what is in front of it.
    (fallbackTitle(object) ?? <Text weight="light">{t("Untitled")}</Text>)
  );

  return (
    <article className="yk-object">
      <div className="yk-object-head">
        <div className="yk-object-side">
          <Cover api={api} app={app} object={object} onChanged={onChanged} />
        </div>

        <div className="yk-object-info">
          {editingTitle && writable ? (
            <FieldEditor
              name={HEADLINE}
              shown={headline?.[0]?.value ?? fallbackTitle(object)}
              own={headline?.find((source) => source.from === null)?.value}
              startOpen
              onClose={() => setEditingTitle(false)}
              onSave={async (next) => {
                await app.objectValueSet(object.id, HEADLINE, next);
                onChanged();
              }}
            />
          ) : (
            <div className="yk-object-title-row">
              <Heading as="h1" className="yk-object-title">
                {title}
              </Heading>
              {writable && (
                <IconButton
                  icon={PencilIcon}
                  aria-label={t("Edit {field}", { field: word(HEADLINE) })}
                  size="small"
                  variant="invisible"
                  onClick={() => setEditingTitle(true)}
                />
              )}
              {onFavourite && (
                <IconButton
                  icon={liked ? HeartFillIcon : HeartIcon}
                  aria-label={liked ? t("Take out of favourites") : t("Add to favourites")}
                  size="small"
                  variant="invisible"
                  className={liked ? "yk-heart" : undefined}
                  onClick={() => onFavourite(!liked)}
                />
              )}
            </div>
          )}

          {shown.length > 0 && (
            <div className="yk-object-labels" aria-label={t("What it is")}>
              {shown.map((region) => (
                <Label key={`${region.property}#${region.instance}`} variant="secondary">
                  {regionTitle(region, counts.get(region.property) ?? 1)}
                </Label>
              ))}
            </div>
          )}

          {(commands.length > 0 || acts.length > 0) && (
            <div className="yk-object-actions">
              {commands.map((command, index) => (
                <Button
                  key={command.key}
                  variant={index === 0 ? "primary" : "default"}
                  leadingVisual={command.icon}
                  onClick={command.run}
                >
                  {command.label}
                </Button>
              ))}
              {acts.map((act) => (
                <Button
                  key={`${act.plugin.id}:${act.action}:${act.property}#${act.instance}`}
                  title={pluginName(act.plugin)}
                  disabled={running !== undefined}
                  onClick={() => run(act)}
                >
                  {running === act.action ? `${label(act.action)}…` : label(act.action)}
                </Button>
              ))}
              {said && (
                <Text size="small" className={said.failed ? "yk-danger" : "yk-muted"}>
                  {said.text}
                </Text>
              )}
            </div>
          )}

          <div className="yk-fields">
            {otherFields.map(([name, sources]) => sharedRow(name, sources))}
            <TermLinks
              api={api}
              app={writable ? app : undefined}
              object={object}
              plugins={plugins}
              onChanged={onChanged}
              onTerm={onTerm}
            />
            {object.locations.map((location) => (
              <div className="yk-field" key={location.path}>
                <span className="yk-field-label">{t("Location")}</span>
                <span className="yk-field-value yk-mono">
                  {location.path}
                  {location.kind === "folder" ? "/" : sizeSuffix(location.size)}
                </span>
              </div>
            ))}
            {writable && (
              <NewField
                isName={isFieldName}
                onAdd={async (name, value) => {
                  await app.objectValueSet(object.id, name, value);
                  onChanged();
                }}
              />
            )}
          </div>
        </div>
      </div>

      <Viewer api={api} object={object} plugins={plugins} loaded={loaded} mounts={mounts} />

      {shown.length > 0 && (
        <div className="yk-regions">
          {shown.map((region) => (
            <PropertyRegion
              key={`${region.property}#${region.instance}`}
              api={api}
              objectId={object.id}
              region={region}
              instancesOfProperty={counts.get(region.property) ?? 1}
              panels={panelsIn(region, contributions, loaded)}
              pressOf={pressOf}
              onChanged={onChanged}
              facets={facets}
              onField={onField}
              onClearAll={writable ? clearerFor(region, object, app) : undefined}
              onSet={
                writable
                  ? async (name, value) => {
                      await app.objectValueSet(object.id, fieldPath(region, name), value);
                      onChanged();
                    }
                  : undefined
              }
            />
          ))}
        </div>
      )}

      {shown.length === 0 &&
        object.locations.length === 0 &&
        Object.keys(object.shared).length === 0 && (
        <Blankslate>
          <Blankslate.Heading>{t("Nothing recorded yet")}</Blankslate.Heading>
          <Blankslate.Description>
            {t("This object exists but carries no values. A scan or an import will fill it in.")}
          </Blankslate.Description>
        </Blankslate>
      )}

      {object.skipped.length > 0 && (
        // Only defects reach here -- values under an uninstalled plugin are
        // filtered out in the bridge. What is left is worth interrupting for.
        <Stack gap="none">
          {object.skipped.map((skipped) => (
            <InlineMessage key={skipped.path} variant="warning">
              {skipped.path}: {skipped.reason}
            </InlineMessage>
          ))}
        </Stack>
      )}

      {writable && (
        <section className="yk-object-more">
          <button
            type="button"
            className="yk-facet-heading"
            aria-expanded={editingMore}
            onClick={() => setEditingMore((open) => !open)}
          >
            {editingMore ? <ChevronDownIcon size={16} /> : <ChevronRightIcon size={16} />}
            <span>{t("What it is, what it points at, where it sits")}</span>
          </button>
          {editingMore && (
            <div className="yk-object-more-body">
              <ObjectEditor api={api} app={app} object={object} plugins={plugins} onChanged={onChanged} />
            </div>
          )}
        </section>
      )}
    </article>
  );
}
