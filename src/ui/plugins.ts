/**
 * Getting the running plugins and their code.
 *
 * A manifest names modules; where a module is depends on how the plugin got
 * here. One compiled in is in the bundle, found through a map Vite builds. An
 * installed one is a file on disk, imported from the address the core serves
 * it at. `loader.ts` is handed one function and cannot tell which happened.
 */

import type { Api } from "../plugin-host/commands.js";
import { loadAll, type Loaded } from "../plugin-host/loader.js";
import { viewComponent, type View } from "../plugin-host/panel.js";
import type { Mount } from "../plugin-host/slots.js";
import type { Manifest } from "../plugin-host/types.js";

/**
 * Every module the built-in plugins can contribute.
 *
 * A glob rather than a bare `import(specifier)`: the specifier is data from a
 * manifest, and a bundler cannot follow a string it does not see at build
 * time. Test files are excluded, or vitest and every fixture would ship.
 */
const BUILT_IN = import.meta.glob(["../../plugins/*/*.{ts,tsx}", "!**/*.test.*"]);

/** Where the core serves a file of an installed plugin. */
export type PluginUrl = (directory: string, file: string) => string;

/**
 * Resolve a manifest's specifier against the plugin's own directory.
 *
 * `./panel` in `plugins/archive/manifest.json` means `plugins/archive/panel`.
 * Resolving it against the importing file instead is a 404 for a file that
 * exists, which reads as a missing plugin rather than a wrong base path.
 */
export async function resolvePluginModule(
  plugins: readonly Manifest[],
  id: string,
  specifier: string,
  urlOf?: PluginUrl,
): Promise<unknown> {
  const plugin = plugins.find((candidate) => candidate.id === id);
  if (!plugin?.directory) {
    throw new Error(`${id} did not say which directory it came from`);
  }
  const file = specifier.replace(/^\.\//, "");

  if (plugin.origin === "installed") {
    if (!urlOf) throw new Error(`${id} is installed, and nothing here can load an installed plugin`);
    return import(/* @vite-ignore */ urlOf(plugin.directory, `${file}.js`));
  }

  // The extension is the resolver's business, which is why the manifest does
  // not name one. Trying both is what makes that true here.
  const base = `../../plugins/${plugin.directory}/${file}`;
  for (const candidate of [`${base}.tsx`, `${base}.ts`]) {
    const load = BUILT_IN[candidate];
    if (load) return load();
  }
  throw new Error(`${specifier} is not a module in plugins/${plugin.directory}`);
}

/** What the shell gathers before a page can draw. */
export interface Context {
  readonly plugins: readonly Manifest[];
  readonly loaded: readonly Loaded[];
  readonly mounts: readonly Mount[];
  /** How many objects the library holds. */
  readonly total: number;
  /** How many change sets are waiting for a person. */
  readonly pending: number;
}

/**
 * Everything the page needs, fetched once.
 *
 * A plugin module that will not load is reported in its `failures` and the
 * rest proceed; the object page names the missing one.
 */
export async function gather(api: Api, urlOf?: PluginUrl): Promise<Context> {
  const plugins = await api.pluginList();
  const loaded = await loadAll(plugins, (specifier, id) => resolvePluginModule(plugins, id, specifier, urlOf));
  const mounts = await api.mountOrder();
  // One id, for the total that comes with it: every object, wherever it sits
  // in the tree. The grid fetches its own pages.
  const page = await api.objectQuery({}, "oldest", 0, 1);
  const pending = await api.changesPending();
  return { plugins, loaded, mounts, total: page.total, pending: pending.length };
}

/** One page a plugin offers, as the sidebar lists it. */
export interface PluginView {
  /** What the shell calls it: the plugin and the title together. */
  readonly key: string;
  readonly plugin: Manifest;
  readonly title: string;
  /** Absent when its module did not load. */
  readonly component: View | undefined;
}

/** Extensions the running plugins say are archives. */
export function archivesOf(plugins: readonly Manifest[]): string[] {
  return [...new Set(plugins.flatMap((plugin) => plugin.contributes?.archives ?? []))];
}

/** Every page the running plugins offer. */
export function viewsOf(plugins: readonly Manifest[], loaded: readonly Loaded[]): PluginView[] {
  return plugins.flatMap((plugin) => {
    const modules = loaded.find((entry) => entry.manifest.id === plugin.id)?.modules;
    return Object.entries(plugin.contributes?.views ?? {}).map(([title, specifier]) => ({
      key: `${plugin.id}/${title}`,
      plugin,
      title,
      component: viewComponent(modules?.get(specifier)),
    }));
  });
}
