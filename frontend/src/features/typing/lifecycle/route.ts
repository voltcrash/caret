import { createEffect, createRoot } from "solid-js";
import { setIsScreenshotting } from "#shared/states/core.ts";
import { setScreenshotWatermark } from "../state/result";
import { preferencesReadiness } from "#app/readiness.ts";
import { setTypingReady } from "#app/startup.ts";
import { setFocusCursorHidden } from "#shared/states/app.ts";
import { resetModifierState } from "../state/modifiers";
import { setFocus, setTestFocusState } from "#shared/states/test.ts";
import { resetIncompleteTests } from "#features/typing/state/incomplete-tests.ts";
import * as Composition from "#shared/states/composition.ts";
import {
  cancelPendingAnimationFrame,
  cancelPendingAnimationFramesStartingWith,
} from "#shared/utils/debounced-animation-frame.ts";
import { isCoarsePointer } from "#shared/utils/pointer.ts";
import { areTestElementsMounted } from "#features/typing/state/test-dom.ts";
import { captureTypingMount } from "../scope";
import { getTestSession } from "../runtime/events/data";
import { getBrowserEngine } from "#shared/engine/owner.client.ts";
import * as Caret from "../runtime/caret";
import * as Funbox from "../runtime/funbox/funbox";
import { getActiveFunboxesWithFunction } from "../runtime/funbox/list";
import * as Layoutfluid from "../runtime/funbox/layoutfluid-funbox-timer";
import * as PaceCaret from "../runtime/pace-caret";
import * as Replay from "../runtime/replay";
import * as Timer from "../runtime/test/timer";
import * as TestUI from "../runtime/test/ui";
import { restart } from "../runtime/test/logic";
import { resetAltGrState } from "../runtime/layout-emulator";
import { getTypingLifecycle } from "#features/typing/state/test-lifecycle/controller.ts";
import { isPreparing } from "#features/typing/state/test-lifecycle/machine.ts";
import {
  disposeEarlyTyping,
  replayEarlyTyping,
} from "../initial/early-input.client";

function applyPostReadyFocus(early: {
  replayed: boolean;
  tapped: boolean;
}): void {
  if (!areTestElementsMounted()) return;
  if (early.replayed) {
    if (!getTestSession().isActive()) return;
    if (!isCoarsePointer() || early.tapped) TestUI.focusWords(true);
    Caret.getCaret().show();
    Caret.updatePosition(true, undefined, true);
    Caret.stopAnimation();
    return;
  }
  if (early.tapped && isCoarsePointer()) {
    TestUI.focusWords();
    return;
  }
  const active = document.activeElement;
  if (
    !isCoarsePointer() &&
    (active === null || active === document.body || active.tagName === "MAIN")
  ) {
    TestUI.focusWords(true);
  }
  Caret.updatePosition(true, undefined, true);
}

/** Wait when a superseding restart replaces startup preparation before replay. */
async function waitForPreparationSettled(mount: {
  isCurrent: () => boolean;
}): Promise<void> {
  const lifecycle = getTypingLifecycle();
  if (!mount.isCurrent() || !isPreparing(lifecycle.state())) return;
  await new Promise<void>((resolve) => {
    createRoot((dispose) => {
      let finished = false;
      const done = (): void => {
        if (finished) return;
        finished = true;
        dispose();
        resolve();
      };
      createEffect(() => {
        if (!mount.isCurrent() || !isPreparing(lifecycle.state())) done();
      });
    });
  });
}

/** Returning always starts a new test; never resumes detached engine/DOM state. */
export async function enterTypingRoute(): Promise<void> {
  const mount = captureTypingMount();
  const lifecycle = getTypingLifecycle();
  const operation = lifecycle.capture();
  let initialized = false;
  let early = { replayed: false, tapped: false };
  try {
    // Preferences can await a slow engine download; Restart needs activation first.
    await operation.wait(preferencesReadiness().wait(), null);
    if (!mount.activate()) return;
    resetIncompleteTests();
    await restart({ noAnim: true });
    await waitForPreparationSettled(mount);
    if (!mount.isCurrent() || lifecycle.state().phase.startsWith("error.")) {
      return;
    }
    try {
      early = replayEarlyTyping();
    } catch (replayError) {
      console.error("Early typing replay failed; resetting test", replayError);
      early = { replayed: false, tapped: false };
      await restart({ noAnim: true });
      await waitForPreparationSettled(mount);
      if (!mount.isCurrent() || lifecycle.state().phase.startsWith("error.")) {
        return;
      }
    }
    initialized = true;
  } catch (error) {
    if (!mount.isCurrent()) return;
    if (mount.isCurrent()) {
      lifecycle.send({ type: "FAIL", error });
    }
    throw error;
  } finally {
    disposeEarlyTyping();
    // A failed initialization must reveal its error; stale mounts cannot
    // release the startup cover over a replacement typing route.
    if (mount.isCurrent()) {
      setTypingReady(true);
      if (initialized) applyPostReadyFocus(early);
    }
  }
}

/** Synchronous teardown: no generation, animation or async work against detached refs. */
export function exitTypingRoute(): void {
  disposeEarlyTyping();
  getTypingLifecycle().send({ type: "UNMOUNT" });
  setTypingReady(false);
  Timer.clear();
  const engine = getBrowserEngine();
  const failed = engine.status().state === "failed";
  if (!failed) PaceCaret.reset();
  Replay.pauseReplay();
  if (!failed) getTestSession().reset();
  engine.releaseSession(!failed);
  for (const funbox of getActiveFunboxesWithFunction("clearGlobal")) {
    funbox.functions.clearGlobal();
  }
  void Funbox.clear();
  Layoutfluid.instantHide();
  window.speechSynthesis?.cancel();
  resetModifierState();
  resetAltGrState();
  Composition.resetComposition();
  Composition.setKoreanStatus(false);
  setIsScreenshotting(false);
  setScreenshotWatermark(undefined);
  setFocus(false);
  setFocusCursorHidden(false);
  setTestFocusState("focused");
  cancelPendingAnimationFrame("focus.set");
  cancelPendingAnimationFramesStartingWith("test-ui");
}
