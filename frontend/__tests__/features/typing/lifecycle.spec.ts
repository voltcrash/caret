import { resetTypingLifecycle } from "../../__harness__/typing-lifecycle";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => {
  return {
    preferences: vi.fn(async () => undefined),
    restart: vi.fn(async () => undefined),
    timerClear: vi.fn(),
    paceReset: vi.fn(),
    pauseReplay: vi.fn(),
    sessionReset: vi.fn(),
    engineRelease: vi.fn(),
    engineFailed: false,
    funboxClear: vi.fn(async () => undefined),
    clearGlobal: vi.fn(),
    layoutfluidHide: vi.fn(),
    altGrReset: vi.fn(),
    focusWords: vi.fn(),
  };
});
vi.mock("../../../src/ts/engine/owner.client", () => ({
  getBrowserEngine: () => ({
    releaseSession: mocks.engineRelease,
    status: () => ({ state: mocks.engineFailed ? "failed" : "ready" }),
  }),
}));

vi.mock("../../../src/app/readiness", () => ({
  preferencesReadiness: () => ({ wait: mocks.preferences }),
}));
vi.mock("../../../src/features/typing/runtime/test/logic", () => ({
  restart: mocks.restart,
}));
vi.mock("../../../src/features/typing/runtime/test/timer", () => ({
  clear: mocks.timerClear,
}));
vi.mock("../../../src/features/typing/runtime/pace-caret", () => ({
  reset: mocks.paceReset,
}));
vi.mock("../../../src/features/typing/runtime/replay", () => ({
  pauseReplay: mocks.pauseReplay,
}));
vi.mock("../../../src/features/typing/runtime/events/data", () => ({
  getTestSession: () => ({ reset: mocks.sessionReset }),
}));
vi.mock("../../../src/features/typing/runtime/funbox/funbox", () => ({
  clear: mocks.funboxClear,
}));
vi.mock("../../../src/features/typing/runtime/funbox/list", () => ({
  getActiveFunboxesWithFunction: () => [
    { functions: { clearGlobal: mocks.clearGlobal } },
  ],
}));
vi.mock(
  "../../../src/features/typing/runtime/funbox/layoutfluid-funbox-timer",
  () => ({ instantHide: mocks.layoutfluidHide }),
);
vi.mock("../../../src/features/typing/runtime/layout-emulator", () => ({
  resetAltGrState: mocks.altGrReset,
}));
vi.mock("../../../src/features/typing/runtime/test/ui", () => ({
  focusWords: mocks.focusWords,
}));

import { mountApplication } from "../../../src/app/application";
import { isTypingReady, setTypingReady } from "../../../src/app/startup";
import {
  enterTypingRoute,
  exitTypingRoute,
} from "../../../src/features/typing/lifecycle/route";
import {
  isTypingRouteActive,
  mountTypingScope,
} from "../../../src/features/typing/scope";
import {
  getModifierState,
  updateModifierState,
} from "../../../src/features/typing/state/modifiers";
import { setTestElements } from "../../../src/features/typing/state/test-dom";
import {
  getFocus,
  getResultVisible,
  getTestInitError,
  isTestActive,
  isTestRestarting,
  setFocus,
} from "../../../src/ts/states/test";
import {
  createTestApplication,
  releaseTestApplication,
} from "../../__harness__/test-application";

releaseTestApplication();
let dispose: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.engineFailed = false;
  mocks.preferences.mockReset().mockResolvedValue(undefined);
  mocks.restart.mockReset().mockResolvedValue(undefined);
  const app = createTestApplication();
  const release = mountApplication(app.application);
  dispose = () => {
    release();
    app.dispose();
  };
});
afterEach(() => dispose());

it("starts a fresh test only after preferences and only for the current mount", async () => {
  const preferences = Promise.withResolvers<undefined>();
  mocks.preferences.mockReturnValue(preferences.promise);
  const leave = mountTypingScope();
  const stale = enterTypingRoute();
  leave();
  const release = mountTypingScope();
  const current = enterTypingRoute();
  expect(mocks.restart).not.toHaveBeenCalled();
  expect(isTypingReady()).toBe(false);
  preferences.resolve(undefined);
  await Promise.all([stale, current]);
  expect(mocks.restart).toHaveBeenCalledExactlyOnceWith({ noAnim: true });
  expect(isTypingReady()).toBe(true);
  release();
});

it("focuses words when route navigation focused main, but keeps focus on interactive controls", async () => {
  const main = document.createElement("main");
  main.tabIndex = -1;
  const input = document.createElement("input");
  document.body.append(main, input);
  const releaseElements = setTestElements({
    words: document.createElement("div"),
    wordsWrapper: document.createElement("div"),
    wordsInput: document.createElement("textarea"),
    caret: document.createElement("div"),
    paceCaret: document.createElement("div"),
    typingTest: document.createElement("div"),
    keyboardProxy: document.createElement("input"),
  });
  try {
    main.focus();
    expect(document.activeElement).toBe(main);
    const releaseFirst = mountTypingScope();
    await enterTypingRoute();
    expect(mocks.focusWords).toHaveBeenCalledExactlyOnceWith(true);
    releaseFirst();

    mocks.focusWords.mockClear();
    input.focus();
    expect(document.activeElement).toBe(input);
    const releaseSecond = mountTypingScope();
    await enterTypingRoute();
    expect(mocks.focusWords).not.toHaveBeenCalled();
    releaseSecond();
  } finally {
    releaseElements();
    main.remove();
    input.remove();
  }
});

it("keeps startup pending until the first test finishes initializing", async () => {
  const initialization = Promise.withResolvers<undefined>();
  mocks.restart.mockReturnValueOnce(initialization.promise);
  const release = mountTypingScope();
  const entered = enterTypingRoute();
  await vi.waitFor(() => expect(mocks.restart).toHaveBeenCalledOnce());
  expect(isTypingReady()).toBe(false);
  initialization.resolve(undefined);
  await entered;
  expect(isTypingReady()).toBe(true);
  release();
});

it("waits for a superseding preparation before marking startup ready", async () => {
  mocks.restart.mockImplementationOnce(async () => {
    resetTypingLifecycle("preparing.loading");
  });
  const release = mountTypingScope();
  const entered = enterTypingRoute();
  await vi.waitFor(() => expect(mocks.restart).toHaveBeenCalledOnce());
  expect(isTypingReady()).toBe(false);
  resetTypingLifecycle("ready");
  await entered;
  expect(isTypingReady()).toBe(true);
  release();
});

it("activates after slow preferences without expiring before restart is available", async () => {
  vi.useFakeTimers();
  const preferences = Promise.withResolvers<undefined>();
  mocks.preferences.mockReturnValueOnce(preferences.promise);
  const release = mountTypingScope();
  const entered = enterTypingRoute().catch(() => undefined);
  try {
    await vi.advanceTimersByTimeAsync(31_000);
    expect(getTestInitError()).toBeNull();
    expect(isTypingReady()).toBe(false);
    expect(mocks.restart).not.toHaveBeenCalled();
    preferences.resolve(undefined);
    await entered;
    expect(isTypingRouteActive()).toBe(true);
    expect(mocks.restart).toHaveBeenCalledExactlyOnceWith({ noAnim: true });
    expect(isTypingReady()).toBe(true);
  } finally {
    preferences.resolve(undefined);
    await entered;
    release();
    vi.useRealTimers();
  }
});

it.each(["resolve", "reject"] as const)(
  "ignores a stale initialization that %ss while its replacement is pending",
  async (outcome) => {
    const oldTest = Promise.withResolvers<undefined>();
    const newTest = Promise.withResolvers<undefined>();
    mocks.restart
      .mockReturnValueOnce(oldTest.promise)
      .mockReturnValueOnce(newTest.promise);
    const leave = mountTypingScope();
    const stale = enterTypingRoute();
    await vi.waitFor(() => expect(mocks.restart).toHaveBeenCalledOnce());
    leave();
    const release = mountTypingScope();
    const current = enterTypingRoute();
    await vi.waitFor(() => expect(mocks.restart).toHaveBeenCalledTimes(2));
    if (outcome === "reject") {
      oldTest.reject(new Error("stale initialization"));
      await stale;
    } else {
      oldTest.resolve(undefined);
      await stale;
    }
    expect(isTypingReady()).toBe(false);
    expect(getTestInitError()).toBeNull();
    newTest.resolve(undefined);
    await current;
    expect(isTypingReady()).toBe(true);
    release();
  },
);

it.each(["preferences", "restart"] as const)(
  "reveals an initialization error when %s fails",
  async (stage) => {
    mocks[stage].mockRejectedValueOnce(new Error("startup failed"));
    const release = mountTypingScope();

    await expect(enterTypingRoute()).rejects.toThrow("startup failed");
    expect(isTypingReady()).toBe(true);
    expect(getTestInitError()).toEqual({ message: "startup failed" });
    expect(isTestRestarting()).toBe(false);
    release();
  },
);

it("tears down timers, funboxes and incomplete state synchronously on exit", () => {
  resetTypingLifecycle("running");
  resetTypingLifecycle("result");
  setFocus(true);
  updateModifierState({ leftShift: true });
  setTypingReady(true);
  exitTypingRoute();
  expect(isTypingReady()).toBe(false);
  expect(mocks.timerClear).toHaveBeenCalledOnce();
  expect(mocks.paceReset).toHaveBeenCalledOnce();
  expect(mocks.pauseReplay).toHaveBeenCalledOnce();
  expect(mocks.sessionReset).toHaveBeenCalledOnce();
  expect(mocks.engineRelease).toHaveBeenCalledOnce();
  expect(mocks.clearGlobal).toHaveBeenCalledOnce();
  expect(mocks.funboxClear).toHaveBeenCalledOnce();
  expect(mocks.layoutfluidHide).toHaveBeenCalledOnce();
  expect(mocks.altGrReset).toHaveBeenCalledOnce();
  expect(isTestActive()).toBe(false);
  expect(getResultVisible()).toBe(false);
  expect(getFocus()).toBe(false);
  expect(getModifierState().shift).toBe(false);
  expect(mocks.restart).not.toHaveBeenCalled();
});

it("releases a failed engine without attempting to reset its poisoned session", () => {
  mocks.engineFailed = true;
  mocks.sessionReset.mockImplementationOnce(() => {
    throw new Error("Poisoned engine");
  });
  exitTypingRoute();
  expect(mocks.sessionReset).not.toHaveBeenCalled();
  expect(mocks.engineRelease).toHaveBeenCalledWith(false);
  expect(mocks.clearGlobal).toHaveBeenCalledOnce();
});
