/**
 * Where the frontend starts.
 *
 * Mounts the app inside Primer's theme provider and nothing else. Anything
 * that could fail — opening a library, loading plugins — already happened in
 * Rust before this window existed, so there is nothing to recover from here.
 */

import { BaseStyles, ThemeProvider } from "@primer/react";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

// Primer's components read their colours, sizes and type from CSS variables
// these files define. Without them every component falls back to the light
// values it was compiled with, which is why the dark theme never appeared:
// the provider said "dark" and nothing was listening.
import "@primer/primitives/dist/css/base/size/size.css";
import "@primer/primitives/dist/css/base/typography/typography.css";
import "@primer/primitives/dist/css/base/motion/motion.css";
import "@primer/primitives/dist/css/functional/size/border.css";
import "@primer/primitives/dist/css/functional/size/breakpoints.css";
import "@primer/primitives/dist/css/functional/size/radius.css";
import "@primer/primitives/dist/css/functional/size/size.css";
import "@primer/primitives/dist/css/functional/size/viewport.css";
import "@primer/primitives/dist/css/functional/size/z-index.css";
import "@primer/primitives/dist/css/functional/spacing/space.css";
import "@primer/primitives/dist/css/functional/motion/motion.css";
import "@primer/primitives/dist/css/functional/typography/typography.css";
import "@primer/primitives/dist/css/functional/themes/light.css";
import "@primer/primitives/dist/css/functional/themes/dark.css";
import "./ui/theme.css";
import "./ui/app.css";
import "./ui/tables.css";
import "./ui/overlays.css";
import "./ui/preferences/plugins.css";

import { language, languageFor, setLanguage, type Language } from "./i18n/index.js";
import { api, App } from "./ui/App.js";
import type { Report } from "./ui/command.js";
import { offerKit } from "./ui/kit.js";
import { LANGUAGE } from "./ui/preferences/General.js";
import { modeFor, parsePreference, THEME, useColorMode, type ThemePreference } from "./ui/theme.js";

// Before the first render: the window speaks the system's language until the
// library says otherwise, and an installed plugin finds React waiting.
setLanguage(languageFor(null, navigator.languages));
offerKit();

function Root(): React.JSX.Element {
  const system = useColorMode();
  const [preference, setPreference] = useState<ThemePreference>("system");

  // Only drawn again for: `t` reads the language itself, and everything below
  // here is drawn again when this changes.
  const [spoken, setSpoken] = useState<Language>(language());
  const speak = (next: Language): void => {
    setLanguage(next);
    setSpoken(next);
  };

  // Going back to a backup makes this another library, settings and all. The
  // whole page starts over, as it would if the application had.
  const [opened, setOpened] = useState<{ readonly times: number; readonly greeting?: Report }>({ times: 0 });
  const reopen = (greeting: Report): void => setOpened(({ times }) => ({ times: times + 1, greeting }));

  // The stored choices, read once. Until they arrive the window follows the
  // OS, which is the default anyway; the settings page changes them live.
  useEffect(() => {
    api
      .settingGet(THEME)
      .then((stored) => setPreference(parsePreference(stored)))
      .catch(() => undefined);
    api
      .settingGet(LANGUAGE)
      .then((stored) => speak(languageFor(stored, navigator.languages)))
      .catch(() => undefined);
  }, [opened]);

  useEffect(() => {
    document.documentElement.lang = spoken;
  }, [spoken]);

  const mode = modeFor(preference, system);

  // On the document too, not only on the provider's element: the body's
  // background and the scrollbars are outside it, and a dark page with a
  // white strip below the last row is the theme half-applied.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset["colorMode"] = mode === "night" ? "dark" : "light";
    root.dataset["lightTheme"] = "light";
    root.dataset["darkTheme"] = "dark";
    root.style.colorScheme = mode === "night" ? "dark" : "light";
  }, [mode]);

  return (
    <StrictMode>
      <ThemeProvider colorMode={mode}>
        <BaseStyles>
          <App
            key={opened.times}
            greeting={opened.greeting}
            onTheme={setPreference}
            onLanguage={speak}
            onReopen={reopen}
          />
        </BaseStyles>
      </ThemeProvider>
    </StrictMode>
  );
}

const container = document.getElementById("root");
if (!container) {
  // index.html is ours, so this cannot happen from a user action -- but
  // failing loudly beats rendering into nothing and leaving a blank window.
  throw new Error("index.html has no #root to mount into");
}

createRoot(container).render(<Root />);
