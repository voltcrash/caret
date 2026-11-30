import { getTypingLifecycle } from "#features/typing/state/test-lifecycle/controller.ts";
import { isUpdateReserved } from "#app/update-safety.ts";
import { captureTypingRoute, isTypingRouteActive } from "../../scope";
import { hideLoaderBar } from "#shared/states/loader-bar.ts";
import { createAppOwned } from "#app/application.ts";
import { onCleanup } from "solid-js";
import * as TestUI from "./ui";
import * as Strings from "#shared/utils/strings.ts";

import * as JSONData from "#shared/utils/json-data.ts";
import * as Numbers from "@caret/util/numbers";
import { showNoticeNotification } from "#shared/states/notifications.ts";
import * as CustomText from "../content/custom-text";
import * as PractiseWords from "../content/practise-words";
import * as Funbox from "../funbox/funbox";
import * as PaceCaret from "../pace-caret";
import * as TestTimer from "./timer";

import * as Replay from "../replay";

import { clearQuoteStats } from "../../state/quote-rate";

import {
  getCustomTextIndicator,
  isAuthenticated,
} from "#shared/states/core.ts";
import {
  isTestRestarting,
  isTestActive,
  isResultCalculating,
} from "#shared/states/test.ts";
import {
  setIsTestInvalid,
  setBailedOut,
} from "#features/typing/state/run-flags.ts";
import {
  isPaceRepeat,
  setIsPaceRepeat,
  setIsRepeated,
} from "#features/typing/state/repeat.ts";
import { pushIncompleteTest } from "#features/typing/state/incomplete-tests.ts";
import { setKoreanStatus } from "#features/typing/state/composition.ts";
import * as TestWords from "./words";
import { configEvent } from "#shared/events/config.ts";
import * as AnalyticsController from "#shared/controllers/analytics-controller.ts";
import { preloadResultHasher } from "../result/hash";

import { highlight } from "#features/typing/state/keymap.ts";
import * as LazyModeState from "../remember-lazy-mode";

import { getActiveFunboxesWithFunction } from "../funbox/list";

import * as CompositionState from "#shared/states/composition.ts";

import { setInputElementValue } from "#features/typing/input/input-element.ts";
import { debounce } from "@caret/util/timing";
import { typedKeys } from "@caret/util/objects";
import { sharedConfigMetadata } from "@caret/web-shared/config/metadata";

import { peekConfig } from "#shared/config/store.ts";
import { setConfig } from "#shared/config/setters.ts";
import { getTestSession, resetTestEvents } from "../events/data";

import { resetModifierState } from "../../state/modifiers";
import { nthElementFromArray } from "#shared/utils/arrays.ts";

import { beginGuestScore } from "../../history/guest-scores.client";
import { testLogicState } from "./logic-state";
import { init } from "../initialization";
import { finish } from "../completion/finish";
export { finish } from "../completion/finish";
export async function retrySavingResult(): Promise<void> {
  const retry = await import("../result/retry");
  await retry.retrySavingResult();
}
function beginTestStart(): boolean {
  if (!isTypingRouteActive() || isUpdateReserved()) {
    return false;
  }

  if (isAuthenticated()) {
    void AnalyticsController.log("testStarted");
    // warm the hasher so saving the result only waits on the request
    void preloadResultHasher().catch(() => undefined);
  } else {
    void AnalyticsController.log("testStartedNoLogin");
  }

  if (!getTypingLifecycle().send({ type: "START" })) return false;
  beginGuestScore();
  TestTimer.clear();
  return true;
}

function finishTestStart(now: number): void {
  for (const fb of getActiveFunboxesWithFunction("start")) {
    fb.functions.start();
  }

  try {
    if (
      peekConfig().paceCaret !== "off" ||
      (peekConfig().repeatedPace && isPaceRepeat())
    ) {
      PaceCaret.start();
    }
  } catch (e) {}
  TestTimer.start(now);
  TestUI.onTestStart();
}

/** Post-projection host side effects after the engine already started the test. */
export function onEngineStarted(now: number): boolean {
  if (!beginTestStart()) return false;
  finishTestStart(now);
  return true;
}

/** Start both lifecycle and engine explicitly (e.g. IME compositionstart). */
export function startTest(now: number): boolean {
  if (!beginTestStart()) return false;
  getTestSession().start(now);
  finishTestStart(now);
  return true;
}

type RestartOptions = {
  withSameWordset?: boolean;
  nosave?: boolean;
  event?: KeyboardEvent;
  practiseMissed?: boolean;
  noAnim?: boolean;
  isQuickRestart?: boolean;
};

export async function restart(options = {} as RestartOptions): Promise<void> {
  const lease = captureTypingRoute();
  if (!lease.isCurrent()) return;
  const defaultOptions = {
    withSameWordset: false,
    practiseMissed: false,
    noAnim: false,
    nosave: false,
    isQuickRestart: false,
  };

  options = { ...defaultOptions, ...options };

  // guards

  const session = getTestSession();
  const decision = session.isPrepared()
    ? session.restartPolicy({
        quick: options.isQuickRestart ?? false,
        withSameWordset: options.withSameWordset ?? false,
        customIsLong: getCustomTextIndicator()?.isLong ?? false,
      })
    : undefined;
  if (decision?.reason === "noQuit") {
    showNoticeNotification(
      "No quit funbox is active. Please finish the test.",
      {
        important: true,
      },
    );
    options.event?.preventDefault();
    return;
  }

  if (isResultCalculating()) {
    options.event?.preventDefault();
    return;
  }
  // Keep rapid keypress guard for quick restarts; explicit/config restarts supersede preparing.*.
  if (isTestRestarting() && options.isQuickRestart) {
    options.event?.preventDefault();
    return;
  }
  const wasActive = isTestActive();
  if (wasActive) {
    if (options.isQuickRestart) {
      if (decision?.preventDefault) options.event?.preventDefault();
      if (decision?.reason === "longTest") {
        let message = "Use your mouse to confirm.";
        if (peekConfig().quickRestart === "tab") {
          message = "Press shift + tab or use your mouse to confirm.";
        } else if (peekConfig().quickRestart === "esc") {
          message = "Press shift + escape or use your mouse to confirm.";
        } else if (peekConfig().quickRestart === "enter") {
          message = "Press shift + enter or use your mouse to confirm.";
        }
        showNoticeNotification(
          `Quick restart disabled in long tests. ${message}`,
          {
            durationMs: 4000,
            important: true,
          },
        );
        return;
      }
    }
  }

  const lifecycle = getTypingLifecycle();
  if (!lifecycle.send({ type: "RESTART" })) return;
  const operation = lifecycle.capture();
  const current = (): boolean => operation.isCurrent() && lease.isCurrent();
  try {
    if (wasActive && decision?.recordIncomplete) {
      TestTimer.clear();
      const { acc, seconds } = getTestSession().abandon(performance.now());
      pushIncompleteTest({ acc: Numbers.roundTo2(acc), seconds });
    }

    if (decision !== undefined) {
      options.withSameWordset = decision.withSameWordset;
    }

    if (
      PractiseWords.before.mode !== null &&
      !options.withSameWordset &&
      !options.practiseMissed
    ) {
      if (PractiseWords.before.punctuation !== null) {
        setConfig("punctuation", PractiseWords.before.punctuation);
      }
      if (PractiseWords.before.numbers !== null) {
        setConfig("numbers", PractiseWords.before.numbers);
      }

      if (PractiseWords.before.customText) {
        CustomText.setText(PractiseWords.before.customText.text);
        CustomText.setLimitMode(PractiseWords.before.customText.limit.mode);
        CustomText.setLimitValue(PractiseWords.before.customText.limit.value);
        CustomText.setPipeDelimiter(
          PractiseWords.before.customText.pipeDelimiter,
        );
      }

      setConfig("mode", PractiseWords.before.mode);
      PractiseWords.resetBefore();
    }

    // reset state

    resetTestEvents();
    TestTimer.clear();
    setIsTestInvalid(false);
    resetModifierState();
    Replay.pauseReplay();
    setBailedOut(false);
    PaceCaret.reset();
    setKoreanStatus(false);
    clearQuoteStats();
    CompositionState.setComposing(false);
    CompositionState.setData("");
    Strings.clearWordDirectionCache();
    testLogicState.testReinitCount = 0;
    testLogicState.lastInitError = null;

    const repeatWithPace = decision?.repeatWithPace ?? false;
    setIsRepeated(options.withSameWordset ?? false);
    setIsPaceRepeat(repeatWithPace);

    // restart

    const state = lifecycle.state();
    const source =
      state.phase === "preparing.exiting" ? state.source : "testPage";
    const noAnim = options.noAnim ?? false;

    await operation.wait(TestUI.fadeOutForRestart(source, noAnim));
    if (!current()) return;

    operation.send("EXIT_DONE");
    setInputElementValue("");

    if (peekConfig().funbox.length > 0) {
      await operation.wait(Funbox.rememberSettings());
      if (!current()) return;
    }

    const initResult = await operation.wait(
      init({ isCurrent: current, signal: operation.signal }),
    );
    if (!current()) return;

    if (!initResult) {
      return;
    }

    await operation.wait(PaceCaret.init({ isCurrent: current }));
    if (!current()) return;

    for (const fb of getActiveFunboxesWithFunction("restart")) {
      fb.functions.restart();
    }

    operation.send("PREPARED");
    TestUI.onTestRestart(source);

    await operation.wait(TestUI.fadeInAfterRestart(noAnim));
    if (!current()) return;
    operation.send("ENTER_DONE");
  } catch (error) {
    if (!current()) return;
    TestTimer.clear();
    hideLoaderBar();
    lifecycle.send({ type: "FAIL", error, token: operation.token });
  }
}

export function fail(reason: string): void {
  getTestSession().finish(performance.now(), reason);
}

const zipfCheck = createAppOwned(() => {
  const check = debounce(250, async () => {
    const lease = captureTypingRoute();
    const supports = await JSONData.checkIfLanguageSupportsZipf(
      peekConfig().language,
    );
    if (!lease.isCurrent()) return;
    if (supports === "no") {
      showNoticeNotification(
        `${Strings.capitalizeFirstLetter(
          Strings.getLanguageDisplayString(peekConfig().language),
        )} does not support Zipf funbox, because the list is not ordered by frequency. Please try another word list.`,
        {
          durationMs: 7000,
        },
      );
    }
    if (supports === "unknown") {
      showNoticeNotification(
        `${Strings.capitalizeFirstLetter(
          Strings.getLanguageDisplayString(peekConfig().language),
        )} may not support Zipf funbox, because we don't know if it's ordered by frequency or not. If you would like to add this label, please contact us.`,
        {
          durationMs: 7000,
        },
      );
    }
  });
  onCleanup(() => check.cancel());
  return check;
});

// ===============================

// Time limits, timer failures and fail() all end the session first.
export function useTestLogicEvents(): void {
  const restartSettings = (): string =>
    JSON.stringify(
      typedKeys(sharedConfigMetadata)
        .filter((key) => sharedConfigMetadata[key].changeRequiresRestart)
        .map((key) => peekConfig()[key]),
    );
  let beforeFullConfig: string | undefined;
  onCleanup(
    getTestSession().on("finish", ({ reason }) => {
      void finish(reason !== undefined);
    }),
  );

  configEvent.useListener(
    ({ key, newValue, previousValue, nosave, skipRestart }) => {
      // Account sync reapplies every setter, including unchanged language values.
      // Compare the settled batch, never its temporary reset to defaults.
      if (key === "fullConfigChange") {
        beforeFullConfig = restartSettings();
        return;
      }
      if (key === "fullConfigChangeFinished") {
        const changed =
          beforeFullConfig !== undefined &&
          beforeFullConfig !== restartSettings();
        beforeFullConfig = undefined;
        if (changed && !skipRestart && isTypingRouteActive()) void restart();
        return;
      }
      if (isTypingRouteActive()) {
        if (key === "language") {
          //automatically enable lazy mode for arabic
          if (
            (newValue as string)?.startsWith("arabic") &&
            LazyModeState.getArabicPref()
          ) {
            setConfig("lazyMode", true, {
              nosave: true,
            });
          }
          if (beforeFullConfig === undefined && newValue !== previousValue) {
            void restart();
          }
        }
        if (key === "difficulty" && !nosave && beforeFullConfig === undefined) {
          void restart();
        }
        if (
          key === "customLayoutfluid" &&
          beforeFullConfig === undefined &&
          peekConfig().funbox.includes("layoutfluid")
        ) {
          void restart();
        }

        if (
          key === "keymapMode" &&
          newValue === "next" &&
          peekConfig().mode !== "zen"
        ) {
          setTimeout(() => {
            highlight(
              nthElementFromArray(
                Array.from(TestWords.words.getCurrent()?.text ?? ""),
                0,
              ) as string,
            );
          }, 0);
        }
        if (
          (key === "language" || key === "funbox") &&
          peekConfig().funbox.includes("zipf")
        ) {
          zipfCheck()();
        }
      }
      if (key === "lazyMode" && !nosave) {
        if (peekConfig().language.startsWith("arabic")) {
          LazyModeState.setArabicPref(newValue);
        }
      }
    },
  );
}
