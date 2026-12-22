/**
 * What the window knows of the library as a whole, and reading it again.
 *
 * `generation` counts the times it changed: a scan, an add, a rename.
 * Everything that reads the library takes it and reads again when it moves,
 * which is the whole of how a change reaches the screen.
 */

import { useCallback, useEffect, useState } from "react";

import { setPluginWords } from "../i18n/index.js";
import type { Api } from "../plugin-host/commands.js";
import { gather, type Context, type PluginUrl } from "./plugins.js";
import { describe } from "./problem.js";

export interface LibraryState {
  /** Absent until the first read is over. */
  readonly context: Context | undefined;
  readonly problem: string | undefined;
  readonly generation: number;
  readonly refresh: () => void;
}

export function useLibrary(api: Api, urlOf: PluginUrl): LibraryState {
  const [context, setContext] = useState<Context | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    setProblem(undefined);
    // The old context stays up while the new one is read. Clearing it would
    // unmount every page, and a person who just added one file three folders
    // down would find themselves back at the root.
    gather(api, urlOf)
      .then((next) => {
        if (!live) return;
        setPluginWords(next.plugins);
        setContext(next);
      })
      .catch((error: unknown) => {
        if (live) setProblem(describe(error));
      });
    return () => {
      live = false;
    };
  }, [api, urlOf, generation]);

  return { context, problem, generation, refresh };
}
