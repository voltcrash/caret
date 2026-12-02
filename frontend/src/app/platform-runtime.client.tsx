import { createEffect, onCleanup, onMount, untrack } from "solid-js";
import { type JSXElement } from "solid-js";

import { Theme } from "../ts/components/core/Theme";
import { ThemeEvents } from "../ts/components/core/ThemeEvents";
import { loadFromLocalStorage } from "../ts/config/lifecycle";
import { setConfig } from "../ts/config/setters";
import { getConfig } from "../ts/config/store";
import { deactivateAnalytics } from "../ts/controllers/analytics-controller";
import { useThemeEvents } from "../ts/controllers/theme-controller";
import { activateWhatsAccepted, getAcceptedCookies } from "../ts/cookies";
import { getBrowserEngine } from "../ts/engine/owner.client";
import { disposeSentry, toggleDebug as toggleSentryDebug } from "../ts/sentry";
import { useConnectionEvents } from "../ts/states/connection";
import { installLogger, toggleDebugLogs } from "../ts/utils/logger";
import { addToGlobal } from "../ts/utils/misc";
import { lockMath } from "./browser-integrity";
import { FontRuntime } from "./font-runtime.client";
import { standalonePages } from "./standalone-pages";
import { isStartupFinished, setChromeReady } from "./startup";

/**
 * Typing and settings use the engine at once; other routes warm it after
 * startup. Standalone pages have no layout to finish startup, so they warm it
 * once preferences settle.
 */
function engineLoadTiming(
  pathname: string,
): "eager" | "deferred" | "preferences" | "never" {
  if (pathname === "/engine-proof") return "never";
  // Route matching decodes the path and ignores case and trailing slashes.
  let decoded = pathname;
  try {
    decoded = decodeURI(pathname);
  } catch {
    // A malformed escape cannot match a route; keep the raw path.
  }
  const route = decoded.replace(/\/+$/, "").toLowerCase() || "/";
  if (standalonePages.has(route)) return "preferences";
  return route === "/" || route === "/settings" ? "eager" : "deferred";
}

/** Platform/preferences only. Never waits for authentication or account history. */
export default function BrowserRuntime(): JSXElement {
  useThemeEvents();
  useConnectionEvents();
  createEffect(() => {
    getAcceptedCookies();
    activateWhatsAccepted();
  });
  onMount(() => {
    lockMath();
    onCleanup(installLogger());
    onCleanup(
      addToGlobal({
        // The store is read-only from the console; edits go through setters.
        config: getConfig,
        setConfig,
        toggleDebugLogs,
        toggleSentryDebug,
      }),
    );
    // Policies are shared with the typing route; preferences/themes still load
    // independently, and the typing failure UI owns download retry. Saved
    // funboxes load the engine through preferences on any route.
    const timing = engineLoadTiming(window.location.pathname);
    const loadEngine = (): void => {
      void getBrowserEngine()
        .load()
        .catch(() => undefined);
    };
    if (timing === "eager") loadEngine();
    if (timing === "deferred") {
      // Load once; the load itself must not subscribe this effect to engine status.
      createEffect((started: boolean) => {
        if (started || !isStartupFinished()) return started;
        untrack(loadEngine);
        return true;
      }, false);
    }
    let disposed = false;
    void loadFromLocalStorage()
      .catch((error: unknown) =>
        console.error("Failed to load preferences", error),
      )
      .finally(() => {
        if (disposed) return;
        setChromeReady(true);
        if (timing === "preferences") loadEngine();
      });
    onCleanup(() => {
      disposed = true;
      deactivateAnalytics();
      disposeSentry();
    });
  });
  return (
    <>
      <FontRuntime />
      <Theme />
      <ThemeEvents />
    </>
  );
}
