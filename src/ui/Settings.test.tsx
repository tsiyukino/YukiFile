import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import type { Api, AppApi, Backup } from "../plugin-host/commands.js";
import type { Ask } from "./ask.js";
import { Settings, type SettingsSection } from "./Settings.js";
import { listFor } from "./preferences/Plugins.js";

const shop = {
  id: "yukifile.vrchat",
  contributes: {
    library_actions: ["fetch booth listings"],
    library_action_module: "./action",
    automatic_actions: ["fetch booth listings"],
    hosts: ["booth.pm"],
    settings: [{ key: "grouping_depth", label: "grouping depth", kind: "number" as const, default: "1" }],
  },
};

function world(section: SettingsSection, over: { ask?: Partial<Ask>; pick?: string } = {}) {
  let settings = [{ key: "theme", value: "dark" }, { key: "old.key", value: "2" }];
  const api = { mountOrder: vi.fn(async () => [{ namespace: "booth", instance: 1 }, { namespace: "gumroad", instance: 1 }]) };
  const app = {
    libraryInfo: vi.fn(async () => ({
      root: "E:\\Avatar",
      chosen: true,
      plugins: [
        { id: "yukifile.vrchat", directory: "vrchat", enabled: true, running: true },
        { id: "yukifile.explorer", directory: "explorer", enabled: false, running: true },
      ],
      skipped: [["broken", "cannot parse"]],
    })),
    settingAll: vi.fn(async () => settings),
    settingSet: vi.fn(async (key: string, value: string) => {
      settings = settings.filter((s) => s.key !== key);
      if (value) settings = [...settings, { key, value }];
    }),
    pluginsEnable: vi.fn(async () => undefined),
    mountOrderSet: vi.fn(async () => undefined),
    pluginInstall: vi.fn(async () => ({ id: "com.example.new" })),
    appRestart: vi.fn(async () => undefined),
    backupList: vi.fn(async (): Promise<Backup[]> => []),
    backupTake: vi.fn(async () => undefined),
    backupRestore: vi.fn(async () => undefined),
    backupRemove: vi.fn(async () => undefined),
  };
  const onReopen = vi.fn();
  const onTheme = vi.fn();
  const onChanged = vi.fn();
  const onLanguage = vi.fn();
  render(
    <Settings
      api={api as unknown as Api}
      app={app as unknown as AppApi}
      ask={(over.ask ?? {}) as Ask}
      dialogs={{ pickFolder: async () => over.pick ?? null, pickPluginArchive: async () => over.pick ?? null, pickPluginFolder: async () => null }}
      section={section}
      onLanguage={onLanguage}
      generation={0}
      onTheme={onTheme}
      onChanged={onChanged}
      onReopen={onReopen}
      plugins={[shop]}
    />,
  );
  return { api, app, onTheme, onLanguage, onChanged, onReopen };
}

describe("how the window looks", () => {
  test("the theme is stored and applied at once", async () => {
    const w = world("general");
    fireEvent.change(await screen.findByLabelText("Theme"), { target: { value: "light" } });
    await waitFor(() => expect(w.app.settingSet).toHaveBeenCalledWith("theme", "light"));
    await waitFor(() => expect(w.onTheme).toHaveBeenCalledWith("light"));
  });

  test("following the system clears the setting rather than storing a word for it", async () => {
    const w = world("general");
    fireEvent.change(await screen.findByLabelText("Theme"), { target: { value: "system" } });
    await waitFor(() => expect(w.app.settingSet).toHaveBeenCalledWith("theme", ""));
  });

  test("so is the language", async () => {
    const w = world("general");
    fireEvent.change(await screen.findByLabelText("Language"), { target: { value: "zh-CN" } });
    await waitFor(() => expect(w.app.settingSet).toHaveBeenCalledWith("language", "zh-CN"));
    await waitFor(() => expect(w.onLanguage).toHaveBeenCalledWith("zh-CN"));
  });
});

describe("the plugins", () => {
  test("says what runs, what waits for a restart, and what could not be read", async () => {
    world("plugins");
    expect((await screen.findByRole("button", { name: "yukifile.vrchat" })).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "yukifile.explorer" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("after restart")).toBeDefined();
    expect(screen.getByText("broken: cannot parse")).toBeDefined();
  });

  test("switching one on is written at once; with everything on there is no list", async () => {
    const w = world("plugins");
    fireEvent.click(await screen.findByRole("button", { name: "yukifile.explorer" }));
    // So that what is installed later runs too.
    await waitFor(() => expect(w.app.pluginsEnable).toHaveBeenCalledWith(null));
  });

  test("a list names what is on", () => {
    const row = (id: string) => ({ id, directory: id, enabled: true, running: true });
    expect(listFor([row("a"), row("b"), row("c")], new Set(["a", "c"]))).toEqual(["a", "c"]);
  });

  test("a restart is offered when it would change something", async () => {
    const w = world("plugins");
    // The banner draws its button twice, once for each width.
    const [restart] = await screen.findAllByRole("button", { name: "Restart now" });
    fireEvent.click(restart!);
    await waitFor(() => expect(w.app.appRestart).toHaveBeenCalled());
  });

  test("installing asks for trust first, then switches the new one on", async () => {
    const confirm = vi.fn(async () => true);
    const w = world("plugins", { ask: { confirm }, pick: "C:/Downloads/new.zip" });
    fireEvent.click(await screen.findByRole("button", { name: "Install a plugin" }));
    fireEvent.click(await screen.findByText("From a zip file…"));
    await waitFor(() => expect(w.app.pluginInstall).toHaveBeenCalledWith("C:/Downloads/new.zip"));
    expect(confirm).toHaveBeenCalled();
    await waitFor(() => expect(w.app.pluginsEnable).toHaveBeenCalledWith(["yukifile.vrchat", "com.example.new"]));
  });

  test("a no installs nothing", async () => {
    const confirm = vi.fn(async () => false);
    const w = world("plugins", { ask: { confirm }, pick: "C:/Downloads/new.zip" });
    fireEvent.click(await screen.findByRole("button", { name: "Install a plugin" }));
    fireEvent.click(await screen.findByText("From a zip file…"));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(w.app.pluginInstall).not.toHaveBeenCalled();
  });

  test("a declared setting shows its default and is stored under the plugin", async () => {
    const w = world("plugins");
    const box = (await screen.findByLabelText("Grouping depth")) as HTMLInputElement;
    expect(box.value).toBe("1");
    fireEvent.change(box, { target: { value: "2" } });
    fireEvent.blur(box);
    await waitFor(() => expect(w.app.settingSet).toHaveBeenCalledWith("yukifile.vrchat/grouping_depth", "2"));
  });

  test("what may run by itself is off until switched on, and switching it on asks for a run", async () => {
    const w = world("plugins");
    const toggle = await screen.findByRole("button", { name: "Automatically: Fetch booth listings" });
    expect(screen.getByText(/booth.pm/)).toBeDefined();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    await waitFor(() => expect(w.app.settingSet).toHaveBeenCalledWith("auto.yukifile.vrchat.fetch_booth_listings", "on"));
    await waitFor(() => expect(w.onChanged).toHaveBeenCalled());
  });
});

describe("the order of sources", () => {
  test("one moves, and every one is named", async () => {
    const w = world("sources");
    fireEvent.click(await screen.findByRole("button", { name: "Move Gumroad up" }));
    await waitFor(() =>
      expect(w.app.mountOrderSet).toHaveBeenCalledWith([
        { namespace: "gumroad", instance: 1 },
        { namespace: "booth", instance: 1 },
      ]),
    );
    await waitFor(() => expect(w.onChanged).toHaveBeenCalled());
  });
});

describe("everything else stored", () => {
  test("is listed without what has a control, set and cleared", async () => {
    const w = world("advanced");
    await screen.findByText("old.key = 2");
    expect(screen.queryByText(/^theme/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Clear old.key" }));
    await waitFor(() => expect(w.app.settingSet).toHaveBeenCalledWith("old.key", ""));

    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "some.key" } });
    fireEvent.change(screen.getByLabelText("Value"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Set" }));
    await waitFor(() => expect(w.app.settingSet).toHaveBeenCalledWith("some.key", "1"));
  });
});

describe("the backups", () => {
  const daily = { name: "a_daily.db", at: Date.now() - 86_400_000, why: "daily" as const, size: 2048, objects: 289 };
  const broken = { name: "b_daily.db", at: Date.now() - 3 * 86_400_000, why: "daily" as const, size: 12, objects: null };
  const backups = (confirm: boolean) => world("backups", { ask: { confirm: vi.fn(async () => confirm) } });

  test("say when they were made and how much was in them, and one that cannot be read cannot be gone back to", async () => {
    backups(true).app.backupList.mockResolvedValue([daily, broken]);
    expect(await screen.findByText(/289 things/)).toBeDefined();
    expect((screen.getAllByRole("button", { name: /Go back to/ })[1] as HTMLButtonElement).disabled).toBe(true);
  });

  test("going back asks first, and then starts the whole window over", async () => {
    const w = backups(true);
    w.app.backupList.mockResolvedValue([daily]);
    fireEvent.click(await screen.findByRole("button", { name: /Go back to/ }));
    await waitFor(() => expect(w.onReopen).toHaveBeenCalledTimes(1));
    expect(w.app.backupRestore).toHaveBeenCalledWith("a_daily.db");
  });

  test("and does nothing when the answer is no", async () => {
    const w = backups(false);
    w.app.backupList.mockResolvedValue([daily]);
    fireEvent.click(await screen.findByRole("button", { name: /Go back to/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Delete the copy/ }));
    await new Promise((done) => setTimeout(done, 20));
    expect(w.app.backupRestore).not.toHaveBeenCalled();
    expect(w.app.backupRemove).not.toHaveBeenCalled();
  });

  test("one is made on request", async () => {
    const w = backups(true);
    fireEvent.click(await screen.findByRole("button", { name: "Back up now" }));
    await waitFor(() => expect(w.app.backupTake).toHaveBeenCalledTimes(1));
  });
});
