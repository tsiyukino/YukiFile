/**
 * What the operating system asks and tells the window, as types.
 *
 * `invoke.ts` supplies them; everything else takes them as arguments, so a
 * test answers a dialog with a function and drops a file with a call.
 */

/** The questions the system's own dialogs answer. `null` is "never mind". */
export interface Dialogs {
  /** A document to import. */
  readonly pickDocument: () => Promise<string | null>;
  /** Where to write an export. */
  readonly pickTarget: () => Promise<string | null>;
  /** A folder to open as a library. */
  readonly pickLibrary: () => Promise<string | null>;
  /** Any folder on this computer, under a title saying what for. */
  readonly pickFolder: (title: string) => Promise<string | null>;
  /** Files to bring into the library. */
  readonly pickFiles: () => Promise<readonly string[]>;
  readonly pickFolders: () => Promise<readonly string[]>;
  /** A plugin to install, packed or as a folder. */
  readonly pickPluginArchive: () => Promise<string | null>;
  readonly pickPluginFolder: () => Promise<string | null>;
}

/** Files being dragged over the window from outside it. */
export type Drop =
  | { readonly kind: "over"; readonly count: number }
  | { readonly kind: "left" }
  | { readonly kind: "drop"; readonly paths: readonly string[] };
