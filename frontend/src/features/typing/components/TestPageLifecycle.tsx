import { onCleanup, onMount } from "solid-js";

import { setTouchTypingFocus } from "#app/test-idle.client.ts";
import { isInputElementFocused } from "#features/typing/input/input-element.ts";
import { peekConfig } from "#shared/config/store.ts";
import {
  getResultVisible,
  isTestActive,
  setTestFocusState,
} from "#shared/states/test.ts";
import { isCoarsePointer } from "#shared/utils/pointer.ts";

import { bindInputListenersTo } from "../input/listeners";
import * as Caret from "../runtime/caret";
import { restart } from "../runtime/test/logic";

export function TestPageLifecycle(props: { input: HTMLTextAreaElement }): null {
  onMount(() => {
    let lostWindowFocus = false;
    const focus = (): void => {
      if (!isInputElementFocused()) return;
      setTouchTypingFocus(isCoarsePointer());
      if (!getResultVisible() && peekConfig().showOutOfFocusWarning) {
        setTestFocusState("focused");
      }
      Caret.show(true, true);
    };
    const focusout = (): void => {
      // Re-tapping the words blurs and refocuses synchronously to reopen the keyboard.
      queueMicrotask(() => {
        if (input.isConnected && document.activeElement !== input) {
          setTouchTypingFocus(false);
        }
      });
      if (!isInputElementFocused()) setTestFocusState("unfocused");
      Caret.hide();
    };
    const windowBlur = (): void => {
      lostWindowFocus = true;
      setTestFocusState("unfocusedWindow");
    };
    const windowFocus = (): void => {
      if (document.visibilityState === "hidden") return;
      // Ignore startup focus and consume paired focus/visibility events once.
      const refreshWords = lostWindowFocus;
      lostWindowFocus = false;
      if (
        refreshWords &&
        !isTestActive() &&
        !getResultVisible() &&
        (peekConfig().mode === "time" || peekConfig().mode === "words")
      ) {
        void restart({ noAnim: true });
      }
      setTestFocusState(isInputElementFocused() ? "focused" : "unfocused");
      if (isInputElementFocused()) Caret.show(true);
    };
    const visibilityChange = (): void => {
      if (document.visibilityState === "hidden") windowBlur();
      if (document.visibilityState === "visible") windowFocus();
    };
    const input = props.input;
    bindInputListenersTo(input);
    input.addEventListener("focus", focus);
    input.addEventListener("focusout", focusout);
    window.addEventListener("blur", windowBlur);
    window.addEventListener("focus", windowFocus);
    document.addEventListener("visibilitychange", visibilityChange);
    onCleanup(() => {
      setTouchTypingFocus(false);
      input.removeEventListener("focus", focus);
      input.removeEventListener("focusout", focusout);
      window.removeEventListener("blur", windowBlur);
      window.removeEventListener("focus", windowFocus);
      document.removeEventListener("visibilitychange", visibilityChange);
    });
  });
  return null;
}
