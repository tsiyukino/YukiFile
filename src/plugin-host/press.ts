/**
 * What a press lends a plugin.
 *
 * `docs.yml` says the network is reached when the user presses a button. A
 * plugin is not a button, so the network and the system's own programs are
 * not on its list; the host lends them for the duration of a press, within
 * what the plugin's manifest named: `hosts` for the network, `opens` for the
 * kinds of file. A panel drawing is not a press and gets the ordinary api.
 */

import type { Api, AppApi, Fetched } from "./commands.js";
import type { Contributes } from "./types.js";

/** The api while an action a person pressed is running. */
export interface PressedApi extends Api {
  httpGet(url: string): Promise<Fetched>;
  coverFetch(url: string): Promise<string>;
  /** Open a file, or one entry of an archive, with the system's program for it. */
  fileOpen(path: string, member?: string | null): Promise<void>;
  /** Show where something is in the system's file manager. */
  fileReveal(path: string): Promise<void>;
}

/**
 * Run some work with the lent api, from a press inside a plugin's own page.
 *
 * What a panel or a view is handed, since it draws its own buttons and the
 * host never sees them pressed.
 */
export type Press = <T>(work: (api: PressedApi) => Promise<T>) => Promise<T>;

/** How far a plugin asked to reach: the part of its manifest that says so. */
export type Reach = Pick<Contributes, "hosts" | "opens">;

/**
 * Whether a URL's host is one a manifest named.
 *
 * `booth.pm` matches itself; `*.booth.pm` matches any one or more labels
 * before it and not `booth.pm` itself. Only https: a plugin told something
 * came from a shop should have heard it from the shop.
 */
export function hostAllowed(hosts: readonly string[], url: string): boolean {
  const match = /^https:\/\/([^/?#]+)/i.exec(url);
  if (!match) return false;
  const host = (match[1] ?? "").split("@").pop()?.split(":")[0]?.toLowerCase() ?? "";
  if (host === "") return false;
  return hosts.some((pattern) => {
    const wanted = pattern.toLowerCase();
    if (wanted.startsWith("*.")) return host.endsWith(wanted.slice(1)) && host !== wanted.slice(2);
    return host === wanted;
  });
}

/** Whether a file's extension is one a manifest named. */
export function openAllowed(opens: readonly string[], name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot !== -1 && opens.includes(name.slice(dot + 1).toLowerCase());
}

/** The lent api, for one plugin's press. */
export function pressedApiFor(api: Api, app: AppApi, reach: Reach): PressedApi {
  const hosts = reach.hosts ?? [];
  const opens = reach.opens ?? [];
  const named = (list: readonly string[]): string => (list.length === 0 ? "none named" : list.join(", "));
  const refuseHost = (url: string): Error =>
    new Error(`${url} is not on a host this plugin may reach (${named(hosts)})`);
  return {
    ...api,
    httpGet: (url) => (hostAllowed(hosts, url) ? app.httpGet(url) : Promise.reject(refuseHost(url))),
    coverFetch: (url) => (hostAllowed(hosts, url) ? app.coverFetch(url) : Promise.reject(refuseHost(url))),
    fileOpen: (path, member) =>
      openAllowed(opens, member ?? path)
        ? app.fileOpen(path, member)
        : Promise.reject(new Error(`${member ?? path} is not a kind of file this plugin may open (${named(opens)})`)),
    fileReveal: (path) => app.fileReveal(path),
  };
}

/**
 * The `press` a panel or a view is handed.
 *
 * Refused when the person has not just clicked or typed: the browser keeps
 * that, and without the check a panel could lend itself the network by
 * drawing. Where the browser does not say, as in a test, the call is taken
 * at its word.
 */
export function pressFor(api: Api, app: AppApi, reach: Reach): Press {
  const lent = pressedApiFor(api, app, reach);
  return (work) => {
    const activation = typeof navigator === "undefined" ? undefined : navigator.userActivation;
    if (activation && !activation.isActive) {
      return Promise.reject(new Error("this needs a press, and nothing was pressed"));
    }
    return work(lent);
  };
}
