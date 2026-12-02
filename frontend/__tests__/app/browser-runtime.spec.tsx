vi.mock("../../src/app/font-runtime.client", () => ({
  FontRuntime: () => null,
}));
import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  load: vi.fn(async () => new Promise<void>(() => undefined)),
  install: vi.fn(),
  restore: vi.fn(),
  activate: vi.fn(),
  deactivate: vi.fn(),
  disposeSentry: vi.fn(),
  theme: vi.fn(),
  engineLoad: vi.fn(async () => undefined),
}));
vi.mock("../../src/ts/engine/owner.client", () => ({
  getBrowserEngine: () => ({ load: state.engineLoad }),
}));
vi.mock("../../src/app/browser-integrity", () => ({ lockMath: vi.fn() }));
vi.mock("../../src/ts/config/lifecycle", () => ({
  loadFromLocalStorage: state.load,
}));
vi.mock("../../src/ts/cookies", () => ({
  getAcceptedCookies: () => ({}),
  activateWhatsAccepted: state.activate,
}));
vi.mock("../../src/ts/controllers/analytics-controller", () => ({
  deactivateAnalytics: state.deactivate,
}));
vi.mock("../../src/ts/sentry", () => ({
  disposeSentry: state.disposeSentry,
  toggleDebug: vi.fn(),
}));
vi.mock("../../src/ts/controllers/theme-controller", async () => {
  const { configEvent } = await import("../../src/ts/events/config");
  return { useThemeEvents: () => configEvent.useListener(state.theme) };
});
vi.mock("../../src/ts/components/core/Theme", () => ({
  Theme: () => <div data-testid="theme" />,
}));
vi.mock("../../src/ts/components/core/ThemeEvents", () => ({
  ThemeEvents: () => null,
}));
vi.mock("../../src/ts/utils/logger", () => ({
  installLogger: () => {
    state.install();
    return state.restore;
  },
  toggleDebugLogs: vi.fn(),
}));

import BrowserRuntime from "../../src/app/platform-runtime.client";
import { setStartupFinished } from "../../src/app/startup";
import { configEvent } from "../../src/ts/events/config";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  setStartupFinished(false);
  window.history.replaceState(null, "", "/");
});

it("mounts without waiting for preferences and releases integrations before remount", () => {
  for (let i = 0; i < 2; i++) {
    const view = render(() => <BrowserRuntime />);
    expect(view.getByTestId("theme")).toBeInTheDocument();
    configEvent.dispatch({ key: "fullConfigChange" });
    expect(state.theme).toHaveBeenCalledTimes(i + 1);
    expect(Reflect.has(window, "toggleDebugLogs")).toBe(true);
    view.unmount();
    expect(Reflect.has(window, "toggleDebugLogs")).toBe(false);
    expect(state.restore).toHaveBeenCalledTimes(i + 1);
    expect(state.disposeSentry).toHaveBeenCalledTimes(i + 1);
    configEvent.dispatch({ key: "fullConfigChange" });
    expect(state.theme).toHaveBeenCalledTimes(i + 1);
  }
});

it("loads the engine at once on typing and settings routes", () => {
  // Route matching ignores case and trailing slashes.
  for (const path of ["/", "/settings", "/Settings/"]) {
    window.history.replaceState(null, "", path);
    render(() => <BrowserRuntime />).unmount();
  }
  expect(state.engineLoad).toHaveBeenCalledTimes(3);
});

it("defers the engine on other routes until startup finishes", () => {
  window.history.replaceState(null, "", "/account");
  render(() => <BrowserRuntime />);
  expect(state.engineLoad).not.toHaveBeenCalled();
  setStartupFinished(true);
  expect(state.engineLoad).toHaveBeenCalledOnce();
  setStartupFinished(false);
  setStartupFinished(true);
  expect(state.engineLoad).toHaveBeenCalledOnce();
});

it("never loads the engine on the engine proof page", () => {
  window.history.replaceState(null, "", "/engine-proof");
  render(() => <BrowserRuntime />);
  setStartupFinished(true);
  expect(state.engineLoad).not.toHaveBeenCalled();
});

it("defers the engine on standalone pages that can navigate into the app", () => {
  window.history.replaceState(null, "", "/404.html");
  render(() => <BrowserRuntime />);
  expect(state.engineLoad).not.toHaveBeenCalled();
  setStartupFinished(true);
  expect(state.engineLoad).toHaveBeenCalledOnce();
});

it("warms the engine on layoutless standalone pages once preferences settle", async () => {
  const preferences = Promise.withResolvers<undefined>();
  state.load.mockReturnValueOnce(preferences.promise);
  // Route matching decodes the path and ignores case and trailing slashes.
  window.history.replaceState(null, "", "/Privacy-Policy%2Ehtml/");
  render(() => <BrowserRuntime />);
  expect(state.engineLoad).not.toHaveBeenCalled();
  preferences.resolve(undefined);
  await vi.waitFor(() => expect(state.engineLoad).toHaveBeenCalledOnce());
});
