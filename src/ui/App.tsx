/**
 * The application shell.
 *
 * Holds where a person is and what they are looking at, and lays the window
 * out: the sidebar, the bar along the top, and the page. What each part does
 * lives with the part; what is here is how they reach each other.
 *
 * # An object's page sits over its place, not instead of it
 *
 * Choosing an object hides the place and shows the object; Back shows the
 * place again exactly as it was -- the same grouping, the same filters, the
 * same scroll. It is hidden rather than unmounted for that reason: a grid
 * that re-read itself on the way back would land a person on the first page
 * of results having opened something from the fifth.
 */

import { Button, Heading, NavList, Spinner, Stack } from "@primer/react";
import {
  ArrowLeftIcon,
  BookmarkIcon,
  FileDirectoryIcon,
  FileSymlinkFileIcon,
  FileZipIcon,
  GitMergeIcon,
  HeartFillIcon,
  HeartIcon,
  KebabHorizontalIcon,
  PencilIcon,
  RedoIcon,
  TrashIcon,
  UndoIcon,
  UnlinkIcon,
} from "@primer/octicons-react";
import { Blankslate, InlineMessage } from "@primer/react/experimental";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { pluginName, t, type Language } from "../i18n/index.js";
import {
  apiFor,
  appApiFor,
  type Api,
  type AppApi,
  type FlatObject,
  type ObjectId,
  type PathAt,
  type Sort,
} from "../plugin-host/commands.js";
import { pressFor } from "../plugin-host/press.js";
import { columnsOf } from "../plugin-host/slots.js";
import { Activity } from "./Activity.js";
import { AddObject } from "./AddObject.js";
import { ArrangeDialog, type Among, type ArrangeMode } from "./Arrange.js";
import { useAsk } from "./ask.js";
import { SelectionBar } from "./Bulk.js";
import type { Command, Report } from "./command.js";
import { vocabulariesOf } from "./edit.js";
import { setFavourite } from "./favourite.js";
import { Files } from "./Files.js";
import { bringFiles, isArchive, moveFiles, recycleFiles, unpackFiles } from "./fileWork.js";
import { FilterSidebar } from "./FilterSidebar.js";
import { facetsOf, filterFor, NOTHING, onlyField, onlyTerm, showing, withText, type Narrowing } from "./filters.js";
import { Inbox } from "./Inbox.js";
import { dialogs, invoke, onFilesDropped, pluginUrl } from "./invoke.js";
import { Guard } from "./Guard.js";
import { LibrarySwitcher } from "./LibrarySwitcher.js";
import { useLibraryWork } from "./libraryWork.js";
import { pointedAt } from "./look.js";
import { CommandMenu } from "./Menu.js";
import { MergeDialog } from "./Merge.js";
import { layoutFrom, LAYOUT, ObjectGrid, type Crumb, type Layout } from "./ObjectGrid.js";
import { ObjectPage } from "./ObjectPage.js";
import { fileCommands, forgetObjects, type ObjectWork } from "./objectWork.js";
import { Palette } from "./Palette.js";
import { placeOf, placesWith, settingsPlace, type Place } from "./places.js";
import { archivesOf, viewsOf } from "./plugins.js";
import { whenMade } from "./preferences/Backups.js";
import { describe } from "./problem.js";
import { QuickLook, type Step } from "./QuickLook.js";
import { ReviewList, ReviewPage } from "./Review.js";
import { SavedViews, useViews } from "./SavedViews.js";
import { Settings, SETTINGS_SECTIONS, type SettingsSection } from "./Settings.js";
import { Sidebar } from "./Sidebar.js";
import { TermList, TermPage, type TermRef } from "./Terms.js";
import type { ThemePreference } from "./theme.js";
import { Tidy } from "./Tidy.js";
import { Toast } from "./Toast.js";
import { TopBar } from "./TopBar.js";
import { useAutomatic } from "./useAutomatic.js";
import { useDeeds } from "./useDeeds.js";
import { useDrop } from "./useDrop.js";
import { allIds } from "./useObjects.js";
import { useKeys } from "./useKeys.js";
import { useLibrary } from "./useLibrary.js";
import { useObjectMenu } from "./useObjectMenu.js";
import { fallbackTitle } from "./words.js";

/** The API every panel is handed, wired to the real Tauri bridge. */
export const api: Api = apiFor(invoke);

/**
 * What only the application's own screens may call.
 *
 * Built from `APP_ONLY` rather than the allowlist, and never handed to a
 * plugin: a form returns values and this is what writes them.
 */
export const app: AppApi = appApiFor(invoke);

export interface AppProps {
  /** The theme setting changed; the window should follow at once. */
  readonly onTheme?: (preference: ThemePreference) => void;
  readonly onLanguage?: (language: Language) => void;
  /** The library became another: start over, saying this. */
  readonly onReopen?: (report: Report) => void;
  /** What to say first. */
  readonly greeting?: Report | undefined;
}

/** The object on the page, read again when the library changes. */
function useObject(id: ObjectId | undefined, generation: number, onFailed: (error: unknown) => void): FlatObject | undefined {
  const [object, setObject] = useState<FlatObject | undefined>(undefined);
  useEffect(() => {
    if (id === undefined) return;
    let live = true;
    api
      .objectFlat(id)
      .then((next) => {
        if (live) setObject(next);
      })
      .catch((error: unknown) => {
        if (live) onFailed(error);
      });
    return () => {
      live = false;
    };
    // Generation too: an edit changes the object without changing which it is.
  }, [id, generation]);
  return object?.id === id ? object : undefined;
}

export function App({ onTheme, onLanguage, onReopen, greeting }: AppProps = {}): React.JSX.Element {
  const { context, problem, generation, refresh } = useLibrary(api, pluginUrl);
  const [root, setRoot] = useState<string | undefined>(undefined);
  const [report, setReportOnly] = useState<Report | undefined>(greeting);
  const deeds = useDeeds(app, setReportOnly, refresh);
  /** Say something, and offer to undo it once it is known which deed it was. */
  const setReport = (next: Report | undefined): void => {
    setReportOnly(next);
    if (next?.undo === undefined) return;
    deeds
      .withUndo(next)
      .then((offered) => setReportOnly((held) => (held === next ? offered : held)))
      .catch(() => undefined);
  };
  const [palette, setPalette] = useState(false);

  // Where the person is, and the object open over it.
  const [place, setPlace] = useState<Place>("library");
  const [chosen, setChosen] = useState<ObjectId | undefined>(undefined);
  // The last object opened, so the grid can mark where the person was.
  const [last, setLast] = useState<ObjectId | undefined>(undefined);

  // Each place's own state, kept here so that leaving does not lose it.
  const [narrowing, setNarrowing] = useState<Narrowing>(NOTHING);
  const [typed, setTyped] = useState("");
  const [trail, setTrail] = useState<readonly Crumb[]>([]);
  const [sort, setSort] = useState<Sort>("name");
  const [layout, setLayout] = useState<Layout>("medium");
  const [labels, setLabels] = useState<ReadonlyMap<string, string>>(new Map());
  const [selected, setSelected] = useState<ReadonlySet<ObjectId>>(new Set());
  const [folder, setFolder] = useState<readonly string[]>([]);
  const [arranging, setArranging] = useState<{ readonly mode: ArrangeMode; readonly among: Among } | undefined>(undefined);
  const [looking, setLooking] = useState<readonly Step[]>([]);
  const [merging, setMerging] = useState<readonly ObjectId[] | undefined>(undefined);
  const [adding, setAdding] = useState<PathAt | undefined>(undefined);
  const [reviewing, setReviewing] = useState<number | undefined>(undefined);
  const [term, setTerm] = useState<TermRef | undefined>(undefined);
  const [section, setSection] = useState<SettingsSection>("general");

  const main = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // Where each place was scrolled to when an object was opened over it.
  const scrolls = useRef(new Map<Place, number>());

  const automatic = useAutomatic(api, app, context, (done) => {
    setReport(done);
    refresh();
  });
  /** The library took something in: read it again, and see to what is automatic. */
  const tookIn = (): void => {
    refresh();
    automatic.kick();
  };

  const { ask, element: question } = useAsk(api);
  const views = useViews(app, ask, setReport);
  const plugins = context?.plugins ?? [];
  const loaded = context?.loaded ?? [];
  const work: ObjectWork = {
    look: (key) => setLooking([{ key }]),
    api,
    app,
    ask,
    archives: archivesOf(plugins),
    plugins,
    loaded,
    mounts: context?.mounts ?? [],
    onReport: setReport,
    onChanged: refresh,
    onGone: (id) => {
      if (chosen === id) setChosen(undefined);
      refresh();
    },
  };
  const libraryWork = useLibraryWork({ api, app, dialogs, plugins, loaded, onReport: setReport, onChanged: tookIn });

  const shown = useObject(chosen, generation, (error) => {
    setReport({ tone: "critical", title: t("That object could not be opened"), detail: describe(error) });
    setChosen(undefined);
  });

  /** Show an object over where the person is. */
  const open = (id: ObjectId): void => {
    if (main.current && chosen === undefined) scrolls.current.set(place, main.current.scrollTop);
    setChosen(id);
    setLast(id);
  };
  const go = (next: Place): void => {
    setChosen(undefined);
    setPlace(next);
  };
  const narrow = (next: Narrowing): void => {
    setNarrowing(next);
    setTyped(next.text);
    go("library");
  };
  /** Show only this, from the top: what following a link means. */
  const only = (next: Narrowing): void => {
    setTrail([]);
    narrow(next);
  };
  const type = (next: string): void => {
    setTyped(next);
    // Searching is looking at the grid, wherever the person was.
    go("library");
  };
  const showTerm = (next: TermRef): void => {
    setTerm(next);
    go("names");
  };

  const { menu, element: objectMenu } = useObjectMenu(work, {
    onOpen: open,
    onSelect: (id) => setSelected((held) => new Set([...held, id])),
  });

  const dropping = useDrop(onFilesDropped, (paths) => {
    const bring = async (): Promise<void> => {
      const into =
        place === "files"
          ? folder.join("/")
          : await ask.folder({ title: t("Bring them into…"), action: t("Copy here") });
      if (into === undefined) return;
      if (await bringFiles(work, paths, into)) {
        setFolder(into === "" ? [] : into.split("/"));
        go("files");
      }
    };
    void bring();
  });

  useKeys({
    onSearch: () => search.current?.focus(),
    onPalette: () => setPalette(true),
    onSelectAll: () => {
      if (place !== "library" || chosen !== undefined) return false;
      allIds(api, filterFor(narrowing, trail[trail.length - 1]?.id ?? null))
        .then((ids) => setSelected(new Set(ids)))
        .catch((error: unknown) =>
          setReport({ tone: "critical", title: t("Nothing was selected"), detail: describe(error) }),
        );
      return true;
    },
    onLook: () => {
      const key = pointedAt();
      if (key !== undefined) setLooking([{ key }]);
      return key !== undefined;
    },
    onUndo: deeds.undo,
    onRedo: deeds.redo,
    onEscape: () => {
      if (chosen !== undefined) setChosen(undefined);
      else setSelected((held) => (held.size === 0 ? held : new Set()));
    },
  });

  // Once: where the library is, and how the person likes it drawn.
  useEffect(() => {
    app
      .libraryInfo()
      .then((info) => setRoot(info.root))
      .catch(() => undefined);
    api
      .settingGet(LAYOUT)
      .then((stored) => setLayout(layoutFrom(stored)))
      .catch(() => undefined);
    app
      .backupRecovered()
      .then((at) => {
        if (at === null) return;
        setReport({
          tone: "warning",
          title: t("The library was damaged and is back from a copy"),
          detail: t("The copy is from {when}. The damaged file was kept beside it.", { when: whenMade(at) }),
        });
      })
      .catch(() => undefined);
  }, []);

  // Typing settles before it searches: a query per keystroke over a large
  // library is work thrown away three times out of four.
  useEffect(() => {
    const timer = setTimeout(() => {
      setNarrowing((held) => (held.text === typed ? held : withText(held, typed)));
    }, 200);
    return () => clearTimeout(timer);
  }, [typed]);

  // An object opens at its top; closing it puts the place back where it was.
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = chosen === undefined ? (scrolls.current.get(place) ?? 0) : 0;
    // Only on opening and closing an object, not on every change of place.
  }, [chosen]);

  if (problem) {
    return (
      <Stack padding="normal" gap="condensed">
        <Heading>Yukifile</Heading>
        <InlineMessage variant="critical">{problem}</InlineMessage>
      </Stack>
    );
  }
  if (!context) {
    return (
      <div className="yk-opening">
        <Spinner aria-label={t("Opening the library")} />
      </div>
    );
  }

  const pages = viewsOf(plugins, loaded);
  const page = pages.find((candidate) => placeOf(candidate) === place);
  const places = placesWith(pages);
  // What a card says under its name: whatever the plugins filter by.
  const detail = facetsOf(plugins);

  /** The files of everything selected, for work on the disk. */
  const selectedPaths = async (): Promise<string[]> =>
    (await api.pathList()).filter((known) => selected.has(known.object)).map((known) => known.path);
  const onSelection = (run: typeof moveFiles): void =>
    void selectedPaths()
      .then((paths) => (paths.length > 0 ? run(work, paths) : false))
      .then((done) => {
        if (done) setSelected(new Set());
      })
      .catch((error: unknown) => setReport({ tone: "critical", title: t("Nothing was changed"), detail: describe(error) }));

  const paletteCommands: Command[] = [
    ...[...places, settingsPlace()].map((row) => ({
      key: `go:${row.place}`,
      group: "go",
      label: row.label,
      icon: row.icon,
      run: () => go(row.place),
    })),
    ...views.views.map((view) => ({
      key: `view:${view.id}`,
      group: "views",
      label: view.name,
      icon: BookmarkIcon,
      run: () => {
        only(view.narrowing);
        setSort(view.sort);
      },
    })),
    ...libraryWork.commands,
    {
      key: "arrange",
      group: "library",
      label: t("Arrange files by a pattern"),
      icon: FileDirectoryIcon,
      run: () => setArranging({ mode: "arrange", among: { objects: "all" } }),
    },
    { key: "undo", group: "undo", label: t("Undo the last change"), detail: "Ctrl+Z", icon: UndoIcon, run: deeds.undo },
    { key: "redo", group: "undo", label: t("Redo what was undone"), detail: "Ctrl+Y", icon: RedoIcon, run: deeds.redo },
  ];

  return (
    <div className="yk-app">
      <Sidebar
        brand={<LibrarySwitcher app={app} dialogs={dialogs} root={root} />}
        places={places}
        settings={settingsPlace()}
        current={place}
        counts={{ library: context.total, review: context.pending }}
        onGo={(next) => {
          // Library from Library is the way home: back to the top of the tree.
          if (next === "library" && place === "library" && chosen === undefined) setTrail([]);
          go(next);
        }}
      >
        {place === "library" && (
          <>
            <SavedViews
              api={api}
              held={views}
              narrowing={narrowing}
              sort={sort}
              onShow={(next, by) => {
                only(next);
                if (by) setSort(by);
              }}
              generation={generation}
            />
            <FilterSidebar
              api={api}
              plugins={plugins}
              narrowing={narrowing}
              onNarrow={narrow}
              onLabels={setLabels}
              generation={generation}
            />
          </>
        )}
        {place === "names" && (
          <TermList
            api={api}
            app={app}
            declared={vocabulariesOf(plugins)}
            generation={generation}
            selected={term}
            onSelect={showTerm}
            onChanged={refresh}
          />
        )}
        {place === "review" && (
          <ReviewList
            api={api}
            generation={generation}
            selected={reviewing}
            onSelect={(set) => {
              setChosen(undefined);
              setReviewing(set);
            }}
          />
        )}
        {place === "settings" && (
          <NavList aria-label={t("Settings sections")}>
            {SETTINGS_SECTIONS.map((offered) => (
              <NavList.Item
                key={offered.id}
                href="#"
                aria-current={section === offered.id ? "page" : false}
                onClick={(event: React.MouseEvent) => {
                  event.preventDefault();
                  setChosen(undefined);
                  setSection(offered.id);
                }}
              >
                {t(offered.label)}
              </NavList.Item>
            ))}
          </NavList>
        )}
      </Sidebar>

      <div className="yk-body">
        <TopBar
          search={search}
          typed={typed}
          onTyped={type}
          onPalette={() => setPalette(true)}
          running={libraryWork.running ?? automatic.running}
          pending={context.pending}
          onReview={() => go("review")}
          commands={libraryWork.commands}
        />

        <main className="yk-main" ref={main}>
          <div className="yk-main-inner">
            {chosen !== undefined && (
              <OpenObject
                object={shown}
                work={work}
                onBack={() => setChosen(undefined)}
                onTerm={(vocab, id) => only(onlyTerm(vocab, id))}
                onField={(field, value) => only(onlyField(field, value))}
              />
            )}

            <div hidden={chosen !== undefined}>
              {place === "library" && (
                <>
                  <ObjectGrid
                    api={api}
                    narrowing={narrowing}
                    onNarrow={narrow}
                    trail={trail}
                    onTrail={setTrail}
                    sort={sort}
                    onSort={setSort}
                    size={layout}
                    onSize={(next) => {
                      setLayout(next);
                      app.settingSet(LAYOUT, next).catch((error: unknown) =>
                        setReport({ tone: "warning", title: t("The layout was not remembered"), detail: describe(error) }),
                      );
                    }}
                    labels={labels}
                    onChoose={open}
                    current={last}
                    generation={generation}
                    detail={detail}
                    columns={columnsOf(plugins)}
                    selected={selected}
                    onSelected={setSelected}
                    onMenu={menu}
                    onFavourite={(summary, on) => void setFavourite(work, [summary.id], on)}
                    onSave={() => void views.save(narrowing, sort)}
                    offers={libraryWork.offers}
                  />
                  {selected.size > 0 && (
                    <SelectionBar
                      api={api}
                      app={app}
                      selected={selected}
                      detail={detail}
                      plugins={plugins}
                      commands={[
                        {
                          key: "favourite",
                          group: "mark",
                          label: t("Add to favourites"),
                          icon: HeartIcon,
                          run: () => void setFavourite(work, [...selected], true),
                        },
                        {
                          key: "unfavourite",
                          group: "mark",
                          label: t("Take out of favourites"),
                          icon: HeartFillIcon,
                          run: () => void setFavourite(work, [...selected], false),
                        },
                        {
                          key: "move",
                          group: "change",
                          label: t("Move to…"),
                          icon: FileSymlinkFileIcon,
                          run: () => onSelection(moveFiles),
                        },
                        {
                          key: "arrange",
                          group: "change",
                          label: t("Arrange by a pattern…"),
                          icon: FileDirectoryIcon,
                          run: () => setArranging({ mode: "arrange", among: { objects: selected } }),
                        },
                        {
                          key: "rename",
                          group: "change",
                          label: t("Rename on disk…"),
                          icon: PencilIcon,
                          run: () => setArranging({ mode: "rename", among: { objects: selected } }),
                        },
                        {
                          key: "unpack",
                          group: "change",
                          label: t("Unpack archives"),
                          icon: FileZipIcon,
                          run: () => onSelection((held, paths) => unpackFiles(held, paths.filter((path) => isArchive(held, path)), false)),
                        },
                        {
                          key: "merge",
                          group: "library",
                          label: t("Make one entry of them…"),
                          icon: GitMergeIcon,
                          disabled: selected.size < 2,
                          run: () => setMerging([...selected]),
                        },
                        {
                          key: "forget",
                          group: "remove",
                          label: t("Forget…"),
                          icon: UnlinkIcon,
                          danger: true,
                          run: () =>
                            void forgetObjects(work, [...selected]).then((gone) => {
                              if (gone) setSelected(new Set());
                            }),
                        },
                        {
                          key: "recycle",
                          group: "remove",
                          label: t("Move to recycle bin…"),
                          icon: TrashIcon,
                          danger: true,
                          run: () => onSelection(recycleFiles),
                        },
                      ]}
                      onClear={() => setSelected(new Set())}
                      onDone={(done) => {
                        setReport(done);
                        setSelected(new Set());
                        refresh();
                      }}
                    />
                  )}
                </>
              )}

              {place === "inbox" && (
                <Inbox work={{ ...work, onChanged: tookIn }} dialogs={dialogs} generation={generation} scans={libraryWork.offers} />
              )}

              {place === "files" &&
                (adding ? (
                  <AddObject
                    // Keyed on the path so picking a different row starts
                    // over rather than carrying one file's forms to another.
                    key={adding.path}
                    api={api}
                    app={app}
                    at={adding}
                    plugins={plugins}
                    loaded={loaded}
                    mounts={context.mounts}
                    onAdded={(id) => {
                      setAdding(undefined);
                      tookIn();
                      open(id);
                    }}
                    onCancel={() => setAdding(undefined)}
                  />
                ) : (
                  <Files
                    api={api}
                    work={work}
                    dialogs={dialogs}
                    generation={generation}
                    trail={folder}
                    onTrail={setFolder}
                    onSelect={open}
                    onAdd={setAdding}
                    onArrange={(mode, paths) => setArranging({ mode, among: { paths } })}
                  />
                ))}

              {place === "names" &&
                (term ? (
                  <TermPage
                    key={`${term.vocab}:${term.id}`}
                    api={api}
                    app={app}
                    ask={ask}
                    term={term}
                    generation={generation}
                    fields={detail.fields}
                    onSelect={open}
                    onShowInGrid={(next) => only(onlyTerm(next.vocab, next.id))}
                    onTerm={setTerm}
                    onChanged={refresh}
                    onReport={setReport}
                  />
                ) : (
                  <Placeholder
                    heading={t("Choose a name")}
                    description={t("Pick one from the list to see everything that points at it, or type a new one to make it.")}
                  />
                ))}

              {place === "review" &&
                (reviewing !== undefined ? (
                  <ReviewPage
                    key={reviewing}
                    api={api}
                    app={app}
                    set={reviewing}
                    onApplied={() => {
                      setReviewing(undefined);
                      refresh();
                    }}
                  />
                ) : context.pending > 0 ? (
                  <Placeholder
                    heading={t("Choose a set of changes")}
                    description={t("Each is a batch of proposed changes. Pick one to decide what it may write.")}
                  />
                ) : (
                  <Placeholder
                    heading={t("Nothing to review")}
                    description={t("When an import would overwrite something a person chose, it waits here.")}
                  />
                ))}

              {place === "activity" && <Activity app={app} generation={generation} onFlip={deeds.flip} onOpen={open} />}

              {place === "tidy" && (
                <Tidy
                  work={work}
                  commands={libraryWork.commands}
                  onArrange={() => setArranging({ mode: "arrange", among: { objects: "all" } })}
                  onOpen={open}
                />
              )}

              {place === "settings" && (
                <Settings
                  api={api}
                  app={app}
                  ask={ask}
                  dialogs={dialogs}
                  section={section}
                  generation={generation}
                  plugins={plugins}
                  onTheme={(preference) => onTheme?.(preference)}
                  onLanguage={(language) => onLanguage?.(language)}
                  onChanged={tookIn}
                  onReopen={(done) => onReopen?.(done)}
                />
              )}

              {page &&
                (page.component ? (
                  <Guard key={place} name={pluginName(page.plugin)}>
                    <page.component
                      api={api}
                      press={pressFor(api, app, page.plugin.contributes ?? {})}
                      generation={generation}
                      onOpen={open}
                      onShow={(what) => only(showing(what))}
                      onChanged={refresh}
                    />
                  </Guard>
                ) : (
                  <Placeholder
                    heading={t("This page did not load")}
                    description={t("The plugin that draws it could not be read. Its other parts may still work.")}
                  />
                ))}
            </div>
          </div>
        </main>
      </div>

      {report && <Toast report={report} onClose={() => setReport(undefined)} />}
      {palette && (
        <Palette
          api={api}
          commands={paletteCommands}
          onObject={open}
          onTerm={showTerm}
          onSearch={(text) => only({ ...NOTHING, text })}
          onClose={() => setPalette(false)}
        />
      )}
      {merging && (
        <MergeDialog
          api={api}
          app={app}
          ids={merging}
          onClose={() => setMerging(undefined)}
          onDone={(done) => {
            setMerging(undefined);
            setSelected(new Set());
            setReport(done);
            refresh();
          }}
        />
      )}
      {arranging && (
        <ArrangeDialog
          api={api}
          app={app}
          mode={arranging.mode}
          among={arranging.among}
          detail={detail}
          onClose={() => setArranging(undefined)}
          onDone={(done) => {
            setArranging(undefined);
            setSelected(new Set());
            setReport(done);
            refresh();
          }}
        />
      )}
      {looking.length > 0 && (
        <QuickLook
          work={work}
          steps={looking}
          onSteps={setLooking}
          onOpen={(id) => {
            setLooking([]);
            open(id);
          }}
        />
      )}
      {libraryWork.element}
      {objectMenu}
      {question}
      {dropping}
    </div>
  );
}

/** An object's page with the way back, and everything that can be done to it. */
function OpenObject({
  object,
  work,
  onBack,
  onTerm,
  onField,
}: {
  readonly object: FlatObject | undefined;
  readonly work: ObjectWork;
  readonly onBack: () => void;
  readonly onTerm: (vocab: string, term: string) => void;
  readonly onField: (field: string, value: string) => void;
}): React.JSX.Element {
  const name = object ? (object.shared["title"]?.[0]?.value ?? fallbackTitle(object) ?? t("Untitled")) : "";
  const commands = object ? fileCommands(object, name, work) : [];
  return (
    <div>
      <div className="yk-page-bar">
        <Button leadingVisual={ArrowLeftIcon} onClick={onBack}>
          {t("Back")}
        </Button>
        {object && (
          <CommandMenu commands={commands} icon={KebabHorizontalIcon}>
            {t("What to do with {name}", { name })}
          </CommandMenu>
        )}
      </div>
      {object ? (
        <ObjectPage
          api={work.api}
          app={work.app}
          object={object}
          plugins={work.plugins}
          loaded={work.loaded}
          mounts={work.mounts}
          commands={commands.filter((command) => command.group === "open")}
          onChanged={work.onChanged}
          onFavourite={(on) => void setFavourite(work, [object.id], on)}
          onTerm={onTerm}
          onField={onField}
        />
      ) : (
        <Spinner aria-label={t("Opening the object")} />
      )}
    </div>
  );
}

/** What an empty page says. */
function Placeholder({ heading, description }: { readonly heading: string; readonly description: string }): React.JSX.Element {
  return (
    <div className="yk-empty">
      <Blankslate>
        <Blankslate.Heading>{heading}</Blankslate.Heading>
        <Blankslate.Description>{description}</Blankslate.Description>
      </Blankslate>
    </div>
  );
}
