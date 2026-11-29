import { resetTypingLifecycle } from "../__harness__/typing-lifecycle";
import { isTestRestarting, getTestInitError } from "../../src/ts/states/test";
import { mockHttpFixture } from "../__harness__/operations";
import { animateAsync } from "../../src/ts/anim";
import * as TestUI from "../../src/features/typing/runtime/test/ui";
import * as TodayTracker from "../../src/features/typing/runtime/today-tracker";
import { retryCompletion } from "../../src/features/typing/runtime/completion/finish";
import { requireApplication } from "../../src/app/application";
import { bindTypingActivity } from "../../src/features/typing/scope";
import { createRoot, onCleanup } from "solid-js";
import type { QuoteWithTextSplit } from "@caret/web-shared/quotes";
import type { LanguageObject } from "@caret/schemas/languages";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  active: false,
  restarting: false,
  calculating: false,
  repeated: false,
  transition: false,
  user: null as { uid: string } | null,
  quote: null as QuoteWithTextSplit | null,
  language: {} as LanguageObject,
  rememberLazy: false,
  noQuit: false,
  inputAccuracy: 96.789,
  generatedWords: ["hello ", "world"],
  allGenerated: true,
  pullSection: undefined as undefined | (() => Promise<false | undefined>),
  sourceActions: [] as unknown[],
  engineLoad: vi.fn(async () => undefined),
  getLanguage: vi.fn<() => Promise<LanguageObject>>(),
  restartPolicy: vi.fn(),
  generate: vi.fn(),
  complete: vi.fn(),
  sessionStart: vi.fn(),
  uiRestart: vi.fn(),
  uiStart: vi.fn(),
  notice: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  setInitError: vi.fn(),
  korean: vi.fn(),
  incomplete: vi.fn(),
  resultUpdate: vi.fn(),
  retryUpdate: vi.fn(),
  signedOut: vi.fn(),
  addResult: vi.fn(),
  capture: vi.fn(),
  saveLocal: vi.fn(),
  finishReason: undefined as string | undefined,
  onFinish: undefined as ((event: { reason?: string }) => void) | undefined,
}));

vi.mock("../../src/features/typing/runtime/content/host.client", () => ({
  getContentHost: () => ({ prepare: mocks.generate }),
}));
vi.mock("../../src/ts/engine/owner.client", () => ({
  getBrowserEngine: () => ({ load: mocks.engineLoad }),
}));

vi.mock("../../src/ts/states/test", async () => ({
  ...(await import("../../src/features/typing/state/test-lifecycle/controller"))
    .lifecycleSelectors,
  getCurrentQuote: () => mocks.quote,
  setLastSignedOutResult: mocks.signedOut,
  setWordsHaveNewline: vi.fn(),
  setWordsHaveTab: vi.fn(),
}));
vi.mock(
  "../../src/features/typing/state/words-content",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../src/features/typing/state/words-content")
    >()),
    setWordsHaveNumbers: vi.fn(),
  }),
);
vi.mock(
  "../../src/features/typing/state/event-log",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../src/features/typing/state/event-log")
    >()),
    setLastEventLog: vi.fn(),
  }),
);
vi.mock(
  "../../src/features/typing/state/run-flags",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../src/features/typing/state/run-flags")
    >()),
    getBailedOut: () => false,
    setBailedOut: vi.fn(),
    setIsTestInvalid: vi.fn(),
  }),
);
vi.mock(
  "../../src/features/typing/state/direction",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../src/features/typing/state/direction")
    >()),
    setIsLanguageRightToLeft: vi.fn(),
    setIsDirectionReversed: vi.fn(),
  }),
);
vi.mock(
  "../../src/features/typing/state/active-word",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../src/features/typing/state/active-word")
    >()),
    getActiveWordIndex: () => 0,
    resetActiveWordIndex: vi.fn(),
  }),
);
vi.mock("../../src/features/typing/state/repeat", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../src/features/typing/state/repeat")
  >()),
  isRepeated: () => mocks.repeated,
  setIsRepeated: (value: boolean) => {
    mocks.repeated = value;
  },
  isPaceRepeat: () => false,
  setIsPaceRepeat: vi.fn(),
}));
vi.mock(
  "../../src/features/typing/state/incomplete-tests",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../src/features/typing/state/incomplete-tests")
    >()),
    getIncompleteTests: () => [],
    pushIncompleteTest: mocks.incomplete,
    resetIncompleteTests: vi.fn(),
    getRestartCount: () => 0,
    getIncompleteSeconds: () => 0,
  }),
);
vi.mock(
  "../../src/features/typing/state/composition",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../src/features/typing/state/composition")
    >()),
    setKoreanStatus: mocks.korean,
  }),
);
vi.mock("../../src/ts/states/core", () => ({
  getCustomTextIndicator: () => undefined,
  isAuthenticated: () => mocks.user !== null,
}));
vi.mock("../../src/ts/auth-client", () => ({
  getAuthenticatedUser: () => mocks.user,
}));
vi.mock("../../src/ts/utils/json-data", () => ({
  getLanguage: async () => await mocks.getLanguage(),
  checkIfLanguageSupportsZipf: async () => "yes",
}));
vi.mock("../../src/features/typing/runtime/test/ui", () => ({
  onTestStart: mocks.uiStart,
  fadeOutForRestart: vi.fn().mockResolvedValue(undefined),
  fadeInAfterRestart: vi.fn().mockResolvedValue(undefined),
  onTestRestart: mocks.uiRestart,
  onTestFinish: vi.fn(),
  setJoiningClass: vi.fn(),
  appendEmptyWordElement: vi.fn(),
  addWord: vi.fn(),
}));
vi.mock("../../src/features/typing/runtime/events/data", () => ({
  getTestSession: (() => {
    const session = {
      isPrepared: () => true,
      restartPolicy: mocks.restartPolicy,
      start: mocks.sessionStart,
      generate: mocks.generate,
      complete: mocks.complete,
      end: vi.fn(),
      finalize: vi.fn(),
      abandon: () => ({ acc: mocks.inputAccuracy, seconds: 0 }),
      finish: (_now: number, reason?: string) => {
        mocks.finishReason = reason;
        mocks.onFinish?.({ reason });
      },
      getFinishReason: () => mocks.finishReason,
      on: (_type: "finish", listener: (event: { reason?: string }) => void) => {
        mocks.onFinish = listener;
        return () => undefined;
      },
    };
    return () => session;
  })(),
  resetTestEvents: () => {
    mocks.finishReason = undefined;
  },
  buildEventLog: () => ({
    events: [],
    context: { targetWords: mocks.generatedWords },
  }),
}));
vi.mock("../../src/features/typing/runtime/funbox/list", () => ({
  getActiveFunboxes: () => [],
  getActiveFunboxesWithFunction: () => [],
  getActiveFunboxNames: () => [],
  findSingleActiveFunboxWithFunction: () =>
    mocks.pullSection === undefined
      ? undefined
      : { name: "poetry", functions: { pullSection: mocks.pullSection } },
  isFunboxActive: (name: string) => name === "no_quit" && mocks.noQuit,
  isFunboxActiveWithProperty: () => false,
}));
vi.mock("../../src/features/typing/runtime/funbox/funbox", () => ({
  rememberSettings: vi.fn().mockResolvedValue(undefined),
  activate: vi.fn().mockResolvedValue(undefined),
  toggleScript: vi.fn(),
}));
vi.mock("../../src/features/typing/runtime/pace-caret", () => ({
  start: vi.fn(),
  reset: vi.fn(),
  init: vi.fn().mockResolvedValue(undefined),
  setLastTestWpm: vi.fn(),
}));
vi.mock("../../src/features/typing/runtime/test/timer", () => ({
  clear: vi.fn(),
  start: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../src/features/typing/runtime/replay", () => ({
  pauseReplay: vi.fn(),
}));
vi.mock("../../src/features/typing/runtime/content/practise-words", () => ({
  before: { mode: null },
  resetBefore: vi.fn(),
}));
vi.mock("../../src/features/typing/runtime/today-tracker", () => ({
  addSeconds: vi.fn(),
}));
vi.mock("../../src/features/typing/runtime/result/screen", () => ({
  update: mocks.resultUpdate,
  updateRetrySaving: mocks.retryUpdate,
  resetResultSaveState: vi.fn(),
  updateTodayTracker: vi.fn(),
  updateSavedResultId: vi.fn(),
  updateDailyLeaderboardRank: vi.fn(),
  showErrorCrownIfNeeded: vi.fn(),
  showCrown: vi.fn(),
  showConfetti: vi.fn(),
}));
vi.mock("../../src/ts/states/notifications", () => ({
  showNoticeNotification: mocks.notice,
  showErrorNotification: mocks.error,
  showSuccessNotification: mocks.success,
}));
vi.mock("../../src/features/typing/runtime/remember-lazy-mode", () => ({
  getRemember: () => mocks.rememberLazy,
  setRemember: (value: boolean) => {
    mocks.rememberLazy = value;
  },
  getArabicPref: () => false,
  setArabicPref: vi.fn(),
}));
vi.mock("../../src/ts/config/setters", async () => {
  const { peekConfig } = await import("../../src/ts/config/store");
  return {
    setConfig: (key: keyof ReturnType<typeof peekConfig>, value: unknown) => {
      Object.assign(peekConfig(), { [key]: value });
    },
    setQuoteLengthAll: vi.fn(),
    toggleFunbox: (name: string) =>
      mocks.sourceActions.push({ op: "disableFunbox", name, noRestart: false }),
  };
});
vi.mock("../../src/ts/db", () => ({
  getSnapshot: () => undefined,
  saveLocalResult: mocks.saveLocal,
  getLocalPB: () => undefined,
}));

vi.mock("../../src/data/collections/tags", () => ({ getActiveTags: () => [] }));
vi.mock("../../src/features/typing/runtime/challenge-controller", () => ({
  verify: () => null,
}));
vi.mock("../../src/ts/controllers/analytics-controller", () => ({
  log: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../src/features/typing/state/quote-rate", () => ({
  clearQuoteStats: vi.fn(),
}));
vi.mock("../../src/ts/states/loader-bar", () => ({
  beginLoaderBar: () => () => undefined,
  showLoaderBar: vi.fn(),
  hideLoaderBar: vi.fn(),
}));
vi.mock("../../src/ts/states/header", () => ({
  trackAccountWork: async <T>(work: () => Promise<T>): Promise<T> =>
    await work(),
}));
vi.mock("../../src/features/typing/state/modifiers", () => ({
  resetModifierState: vi.fn(),
}));
vi.mock("../../src/ts/sentry", () => ({ captureException: mocks.capture }));
vi.mock("../../src/ts/anim", () => ({
  animateAsync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../src/features/typing/runtime/result/hash", () => ({
  hashResult: vi.fn().mockResolvedValue("hash"),
  preloadResultHasher: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../src/ts/engine/analysis.client", () => ({
  analyze: () => ({ reason: null, afk: false }),
  getAnalysis: () => ({
    incompleteTestSeconds: 0,
    dateDurationMs: 0,
    inputHistory: [],
  }),
  getMissedWords: () => ({}),
  getWordBurstHistory: () => [],
}));

import { peekConfig, setConfigStore } from "../../src/ts/config/store";
import { configEvent } from "../../src/ts/events/config";
import { getDefaultConfig } from "../../src/ts/constants/default-config";
import {
  fail,
  finish,
  restart,
  retrySavingResult,
  startTest,
  useTestLogicEvents,
} from "../../src/features/typing/runtime/test/logic";

let disposeRuntime: () => void;
afterEach(() => disposeRuntime());
beforeEach(() => {
  resetTypingLifecycle();
  mocks.engineLoad.mockReset().mockResolvedValue(undefined);
  mocks.restartPolicy
    .mockReset()
    .mockImplementation((options: { withSameWordset?: boolean }) => ({
      allowed: true,
      reason: null,
      withSameWordset: options.withSameWordset ?? false,
      recordIncomplete: true,
      preventDefault: false,
      repeatWithPace: false,
    }));
  vi.clearAllMocks();
  disposeRuntime = createRoot((dispose) => {
    onCleanup(bindTypingActivity(() => !mocks.transition));
    useTestLogicEvents();
    return dispose;
  });
  Object.assign(mocks, {
    allGenerated: true,
    pullSection: undefined,
    sourceActions: [],
    active: false,
    restarting: false,
    calculating: false,
    repeated: false,
    transition: false,
    user: null,
    quote: null,
    rememberLazy: false,
    noQuit: false,
    generatedWords: ["hello ", "world"],
    language: { name: "english", words: ["hello", "world"] },
  });
  Object.assign(peekConfig(), getDefaultConfig(), {
    mode: "words",
    words: 15,
    language: "english",
    resultSaving: true,
  });
  mocks.getLanguage.mockImplementation(async () => mocks.language);
  mocks.generate.mockImplementation(async () => ({
    words: mocks.generatedWords,
    sectionIndexes: [0, 0],
    hasTab: false,
    hasNewline: false,
  }));
  mocks.complete.mockReturnValue({
    wpm: 80,
    rawWpm: 80,
    acc: 100,
    testDuration: 15,
    afkDuration: 0,
    mode: "words",
    mode2: "15",
    language: "english",
    funbox: [],
    punctuation: false,
    numbers: false,
    difficulty: "normal",
    lazyMode: false,
  });
  mocks.addResult.mockResolvedValue({ status: 200, body: { data: {} } });
  mocks.resultUpdate.mockResolvedValue(undefined);
});

describe("test lifecycle state", () => {
  it("scores against the finalized configuration even if settings change during the fade", async () => {
    const fade = Promise.withResolvers<undefined>();
    vi.mocked(animateAsync).mockReturnValueOnce(fade.promise);
    resetTypingLifecycle("running");
    const pending = finish();
    setConfigStore("words", 100);
    fade.resolve(undefined);
    await pending;
    expect(mocks.complete.mock.calls[0]?.[1].config.words).toBe(15);
  });

  it("retries a failed presentation without recording daily time or saving twice", async () => {
    mocks.user = { uid: "user" };
    mocks.resultUpdate.mockRejectedValueOnce(new Error("chart failed"));
    resetTypingLifecycle("running");
    await finish();
    await retryCompletion();
    expect(mocks.resultUpdate).toHaveBeenCalledTimes(2);
    expect(mocks.complete).toHaveBeenCalledOnce();
    expect(TodayTracker.addSeconds).toHaveBeenCalledOnce();
    expect(mocks.addResult).toHaveBeenCalledOnce();
  });

  it("ignores a quick restart while the first fade is pending", async () => {
    const fade = Promise.withResolvers<undefined>();
    vi.mocked(TestUI.fadeOutForRestart).mockReturnValueOnce(fade.promise);
    const first = restart();
    const event = { preventDefault: vi.fn() } as unknown as KeyboardEvent;
    await restart({ event, isQuickRestart: true });
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(mocks.generate).not.toHaveBeenCalled();
    fade.resolve(undefined);
    await first;
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(isTestRestarting()).toBe(false);
  });

  it("supersedes a pending fade on a non-quick restart and drops the stale preparation", async () => {
    const fade = Promise.withResolvers<undefined>();
    vi.mocked(TestUI.fadeOutForRestart).mockReturnValueOnce(fade.promise);
    const first = restart();
    const second = restart();
    await second;
    fade.resolve(undefined);
    await first;
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(isTestRestarting()).toBe(false);
  });

  it("drops preparation after the route leaves during its fade", async () => {
    const fade = Promise.withResolvers<undefined>();
    vi.mocked(TestUI.fadeOutForRestart).mockReturnValueOnce(fade.promise);
    const pending = restart();
    mocks.transition = true;
    fade.resolve(undefined);
    await pending;
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.uiRestart).not.toHaveBeenCalled();
  });

  it("times out preparation, retries, and ignores the old generation reply", async () => {
    vi.useFakeTimers();
    try {
      const stale = Promise.withResolvers<ReturnType<typeof mocks.generate>>();
      mocks.generate.mockReturnValueOnce(stale.promise);
      const first = restart();
      await vi.waitFor(() => expect(mocks.generate).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(30_000);
      await first;
      expect(isTestRestarting()).toBe(false);
      expect(getTestInitError()?.message).toContain("timed out");
      await restart();
      expect(mocks.uiRestart).toHaveBeenCalledOnce();
      stale.resolve({
        words: ["stale"],
        sectionIndexes: [0],
        hasTab: false,
        hasNewline: false,
      });
      await Promise.resolve();
      expect(mocks.uiRestart).toHaveBeenCalledOnce();
      expect(getTestInitError()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("releases a failed restart and permits retry", async () => {
    vi.mocked(TestUI.fadeOutForRestart).mockRejectedValueOnce(
      new Error("fade failed"),
    );
    await restart();
    expect(isTestRestarting()).toBe(false);
    await restart();
    expect(mocks.generate).toHaveBeenCalledOnce();
  });

  it.each(["english", "spanish"] as const)(
    "keeps %s words when an account config batch changes only appearance",
    async (language) => {
      setConfigStore("language", language);
      configEvent.dispatch({ key: "fullConfigChange" });
      // Full config application resets defaults before calling every setter.
      setConfigStore("language", "english");
      setConfigStore("theme", "serika");
      setConfigStore("language", language);
      configEvent.dispatch({
        key: "language",
        previousValue: "english",
        newValue: language,
        nosave: true,
      });
      configEvent.dispatch({ key: "fullConfigChangeFinished" });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.engineLoad).not.toHaveBeenCalled();
      expect(mocks.generate).not.toHaveBeenCalled();
    },
  );

  it("restarts once with the settled settings when an account config changes the test", async () => {
    configEvent.dispatch({ key: "fullConfigChange" });
    configEvent.dispatch({
      key: "language",
      previousValue: "english",
      newValue: "english",
      nosave: true,
    });
    expect(mocks.engineLoad).not.toHaveBeenCalled();
    setConfigStore("words", 25);
    configEvent.dispatch({ key: "fullConfigChangeFinished" });
    await vi.waitFor(() => expect(mocks.uiRestart).toHaveBeenCalledOnce());
    expect(mocks.generate).toHaveBeenCalledOnce();
  });

  it("does not restart for an unchanged language event", async () => {
    configEvent.dispatch({
      key: "language",
      previousValue: "english",
      newValue: "english",
      nosave: true,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.engineLoad).not.toHaveBeenCalled();
  });

  it("saves the completed payload with its server ID before collection normalization", async () => {
    mocks.user = { uid: "user" };
    resetTypingLifecycle("running");
    mocks.addResult.mockResolvedValue({
      status: 200,
      body: { data: { insertedId: "saved-result", isPb: true } },
    });
    await finish();
    const saved = mocks.saveLocal.mock.calls[0]?.[0].result;
    expect(saved).toMatchObject({
      _id: "saved-result",
      uid: "user",
      hash: "hash",
      isPb: true,
      wpm: 80,
    });
    expect(saved).not.toHaveProperty("words");
    expect(saved).not.toHaveProperty("timeTyping");
    expect(saved).not.toHaveProperty("dayTimestamp");
  });
  it("rejects starts outside the active typing route", () => {
    mocks.transition = true;
    expect(startTest(100)).toBe(false);
    expect(mocks.sessionStart).not.toHaveBeenCalled();
    mocks.transition = false;
    expect(startTest(100)).toBe(true);
    expect(mocks.sessionStart).toHaveBeenCalledWith(100);
    expect(mocks.uiStart).toHaveBeenCalledOnce();
  });

  it.each(["restarting", "calculating", "noQuit"] as const)(
    "rejects restarts while %s",
    async (guard) => {
      resetTypingLifecycle(
        guard === "restarting"
          ? "preparing.exiting"
          : guard === "calculating"
            ? "completing.loading"
            : "running",
      );
      if (guard === "noQuit") {
        mocks.restartPolicy.mockReturnValueOnce({
          allowed: false,
          reason: "noQuit",
          preventDefault: true,
          withSameWordset: false,
          recordIncomplete: false,
          repeatWithPace: false,
        });
      }
      const event = { preventDefault: vi.fn() } as unknown as KeyboardEvent;
      await restart({
        event,
        isQuickRestart: guard === "restarting",
      });
      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(mocks.generate).not.toHaveBeenCalled();
    },
  );

  it("allows non-quick restarts to supersede an in-flight preparation", async () => {
    resetTypingLifecycle("preparing.loading");
    await restart();
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(isTestRestarting()).toBe(false);
  });

  it("keeps failed Wasm loading out of the typing loop and retries on restart", async () => {
    mocks.engineLoad.mockRejectedValueOnce(
      new Error("Typing engine download failed: 503"),
    );
    await restart();
    expect(getTestInitError()).toEqual({
      message: "Typing engine download failed: 503",
    });
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(isTestRestarting()).toBe(false);
    await restart();
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.uiRestart).toHaveBeenCalledWith("testPage");
  });

  it("caps initialization retries and starts a fresh retry budget on restart", async () => {
    const error = new Error("generation failed");
    mocks.generate.mockRejectedValue(error);
    await restart();
    expect(mocks.generate).toHaveBeenCalledTimes(3);
    expect(getTestInitError()).toEqual({
      message: "generation failed",
    });
    expect(mocks.capture).toHaveBeenCalledWith(error);
    expect(isTestRestarting()).toBe(false);
    mocks.generate.mockResolvedValue({
      words: ["ok"],
      sectionIndexes: [0],
      hasTab: false,
      hasNewline: false,
    });
    await restart();
    expect(mocks.generate).toHaveBeenCalledTimes(4);
    expect(mocks.uiRestart).toHaveBeenCalledWith("testPage");
  });

  it("fails immediately on language-load error with one toast and stores the real error", async () => {
    const error = new Error("language fetch failed");
    mocks.getLanguage.mockRejectedValue(error);
    await restart();
    expect(mocks.getLanguage).toHaveBeenCalledTimes(1);
    expect(mocks.error).toHaveBeenCalledTimes(1);
    expect(mocks.capture).toHaveBeenCalledWith(error);
    expect(getTestInitError()).toEqual({ message: "language fetch failed" });
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("remembers a lazy-mode notice until lazy mode becomes available", async () => {
    mocks.language.noLazyMode = true;
    setConfigStore("lazyMode", true);
    await restart();
    expect(peekConfig().lazyMode).toBe(false);
    expect(mocks.rememberLazy).toBe(true);
    setConfigStore("lazyMode", true);
    await restart();
    expect(mocks.notice).toHaveBeenCalledTimes(1);
    mocks.language.noLazyMode = false;
    await restart();
    expect(peekConfig().lazyMode).toBe(true);
    expect(mocks.rememberLazy).toBe(false);
    mocks.language.noLazyMode = true;
    await restart();
    expect(mocks.notice).toHaveBeenCalledTimes(2);
    mocks.language.noLazyMode = false;
    await restart();
  });

  it("clears the failure reason on restart", async () => {
    resetTypingLifecycle("running");
    fail("min wpm");
    await vi.waitFor(() => expect(mocks.resultUpdate).toHaveBeenCalled());
    expect(mocks.resultUpdate.mock.calls[0]?.[2]).toBe("min wpm");

    await restart();
    resetTypingLifecycle("running");
    await finish();
    expect(mocks.resultUpdate.mock.calls[1]?.[2]).toBe("");
  });

  it("allows one save retry until another retryable response arrives", async () => {
    mocks.user = { uid: "user" };
    resetTypingLifecycle("running");
    mocks.addResult.mockResolvedValueOnce({
      status: 500,
      body: { message: "Unavailable" },
    });
    await finish();
    expect(mocks.retryUpdate).toHaveBeenCalledWith(true);
    await retrySavingResult();
    expect(mocks.addResult).toHaveBeenCalledTimes(2);
    await retrySavingResult();
    expect(mocks.addResult).toHaveBeenCalledTimes(2);
    expect(mocks.success).toHaveBeenCalledWith("Result saved", {
      important: true,
    });
  });
});

describe("shared test decisions", () => {
  it.each([
    ["hello", false],
    ["한글", true],
    ["한", true],
    ["ㄱ", true],
    ["\ua960", true],
    ["\ud7b0", true],
    ["日本語", false],
  ] as const)("detects Korean text in %s", async (text, expected) => {
    mocks.generatedWords = [text];
    await restart();
    expect(mocks.korean).toHaveBeenLastCalledWith(expected);
  });

  it.each(["off", "typing"] as const)(
    "preserves repeatQuotes=%s on an active quote restart",
    async (repeatQuotes) => {
      setConfigStore("mode", "quote");
      setConfigStore("repeatQuotes", repeatQuotes);
      mocks.quote = { language: "english", id: 1 } as QuoteWithTextSplit;
      mocks.restartPolicy.mockReturnValueOnce({
        allowed: true,
        reason: null,
        withSameWordset: repeatQuotes === "typing",
        repeatWithPace: repeatQuotes === "typing",
        recordIncomplete: true,
        preventDefault: false,
      });
      resetTypingLifecycle("running");
      await restart();
      expect(mocks.repeated).toBe(repeatQuotes === "typing");
    },
  );

  it("does not repeat a quote after changing its language", async () => {
    setConfigStore("mode", "quote");
    setConfigStore("repeatQuotes", "typing");
    mocks.quote = { language: "spanish", id: 1 } as QuoteWithTextSplit;
    resetTypingLifecycle("running");
    await restart();
    expect(mocks.repeated).toBe(false);
  });

  it("rejects undefined and NaN completed fields before saving", async () => {
    mocks.complete.mockReturnValue({ wpm: NaN, nested: [undefined] });
    resetTypingLifecycle("running");
    await finish();
    expect(mocks.error).toHaveBeenCalledWith(
      "Failed to build result object: One of the fields is undefined or NaN",
    );
    expect(mocks.signedOut).not.toHaveBeenCalled();
  });
});

it("drops completion presentation after forced navigation during the fade", async () => {
  let resolve!: () => void;
  vi.mocked(animateAsync).mockImplementationOnce(
    async () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  resetTypingLifecycle("running");
  const completion = finish();
  mocks.transition = true;
  resolve();
  await completion;
  expect(mocks.resultUpdate).not.toHaveBeenCalled();
  expect(mocks.addResult).not.toHaveBeenCalled();
});

it("never applies a pending save acknowledgement to another actor", async () => {
  let resolve!: (value: {
    status: number;
    body: { data: { insertedId: string } };
  }) => void;
  mocks.addResult.mockImplementationOnce(
    async () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  mocks.user = { uid: "user" };
  resetTypingLifecycle("running");
  const completion = finish();
  await vi.waitFor(() => expect(mocks.addResult).toHaveBeenCalledOnce());
  requireApplication().accountData.setActor("other-actor");
  resolve({ status: 200, body: { data: { insertedId: "old-actor-result" } } });
  await completion;
  expect(mocks.saveLocal).not.toHaveBeenCalled();
  requireApplication().accountData.setActor(null);
});

mockHttpFixture("results.add", async (input) => await mocks.addResult(input));

// Active source failure ordering is frozen in source-recovery.json and verified
// natively (content.rs), through Wasm (engine-proof.migration.ts), and by the
// owned browser content/projection tests. The removed addWord callback no longer
// owns source fetching or completion.
