import { createMemo, JSXElement, onCleanup, onMount } from "solid-js";

import { isTypingReady } from "#app/startup.ts";
import { isInputElementFocused } from "#features/typing/input/input-element.ts";
import { getActiveWordIndex } from "#features/typing/state/active-word.ts";
import { setTestElements } from "#features/typing/state/test-dom.ts";
import { getConfig } from "#shared/config/store.ts";
import { getBrowserEngine } from "#shared/engine/owner.client.ts";
import { isWordsWrapperVisible } from "#shared/states/funbox.ts";
import {
  getResultVisible,
  getTestInitError,
  isTestRestarting,
} from "#shared/states/test.ts";
import { cn } from "#shared/utils/cn.ts";
import { isCoarsePointer } from "#shared/utils/pointer.ts";

import { focusWords } from "../runtime/test/ui";
import { words } from "../runtime/test/words";
import {
  getWordsWrapperHeight,
  getWordsInputStyle,
} from "../state/words-layout";
import { CapsWarning } from "./CapsWarning";
import { CompositionDisplay } from "./CompositionDisplay";
import { EndTestButton } from "./EndTestButton";
import { FinishZenButton } from "./FinishZenButton";
import { FunboxTimers } from "./FunboxTimer";
import { GuestScores } from "./GuestScores";
import { useWordsInputScroll } from "./hooks/useWordsInputScroll";
import { Keymap } from "./Keymap";
import { LiveStatsMini } from "./live-stats/LiveStatsMini";
import { LiveStatsTextBottom } from "./live-stats/LiveStatsTextBottom";
import { LiveStatsTextTop } from "./live-stats/LiveStatsTextTop";
import { TestModesNotice } from "./modes-notice/TestModesNotice";
import { OutOfFocusWarning } from "./OutOfFocusWarning";
import { RestartTestButton } from "./RestartTestButton";
import { LazyResult } from "./result/LazyResult";
import { ResultAnnouncement } from "./result/ResultAnnouncement";
import { SaveProgressButton } from "./SaveProgressButton";
import { TestConfig } from "./TestConfig";
import { TestInitFailed } from "./TestInitFailed";
import { TestLoading } from "./TestLoading";
import { TestPageLifecycle } from "./TestPageLifecycle";
import { TypingEvents } from "./TypingEvents";
import { Words } from "./Words";
import { Caret } from "./words/Caret";
import { getWordsFontSize } from "./words/font";
import { useWordsWrapperSizing } from "./words/wrapper-sizing";

export function TestPage(
  props: { ref?: (el: HTMLDivElement) => void; class?: string } = {},
): JSXElement {
  const refs = {} as Parameters<typeof setTestElements>[0];
  const prompt = createMemo(() => {
    if (!isTypingReady() || isTestRestarting()) return "Preparing typing test.";
    if (getConfig.mode === "zen") {
      return "Free typing. Type your own text, then finish the test.";
    }
    const index = getActiveWordIndex();
    const current = words.get(index)?.text;
    const next = words.get(index + 1)?.text;
    return current === undefined
      ? "Typing test."
      : `Type: ${current}.${next === undefined ? "" : ` Next: ${next}.`} Use Space to advance and Backspace to correct.`;
  });

  onMount(() => {
    onCleanup(setTestElements(refs));
    useWordsInputScroll(refs.wordsWrapper, refs.wordsInput);
    useWordsWrapperSizing(refs.wordsWrapper);
  });

  return (
    <div
      ref={(el) => {
        props.ref?.(el);
      }}
      class={cn(
        "page pageTest full-width content-grid relative col-[full-width] grid h-full grid-rows-[1fr_auto_1fr]",
        props.class,
      )}
      data-nosnippet
    >
      <div class={cn("full-width", getResultVisible() && "hidden")}>
        <TestConfig />
      </div>
      <TestInitFailed />
      <div
        class={cn(
          "content-grid full-width row-start-2",
          getTestInitError() !== null && "hidden",
        )}
      >
        <div
          id="typingTest"
          ref={(el) => (refs.typingTest = el)}
          class="content-grid full-width-padding relative mx-auto w-full"
          style={{ "font-size": getWordsFontSize(getConfig.fontSize) }}
        >
          <CapsWarning />
          <FunboxTimers />
          <TestModesNotice />
          <LiveStatsTextTop />
          <LiveStatsMini />
          <div
            id="wordsWrapper"
            ref={(el) => (refs.wordsWrapper = el)}
            class={cn(
              "content-grid full-width relative [overflow:visible_clip] [--c-dot--error:var(--error-color)] [--c-dot:var(--text-color)] pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]",
              "[&.tape]:overflow-hidden [&.tape]:[mask-image:linear-gradient(90deg,transparent_1%,black_10%,black_90%,transparent_99%)]",
              !isWordsWrapperVisible() && "hidden",
              getConfig.tapeMode !== "off" && "tape",
              getConfig.blindMode && "blind",
              (getConfig.indicateTypos === "below" ||
                getConfig.indicateTypos === "both") &&
                "indicateTyposBelow",
              getConfig.hideExtraLetters && "hideExtraLetters",
            )}
            style={{ height: getWordsWrapperHeight() }}
            translate="no"
            onMouseDown={(e) => {
              // Keep focus on the hidden input so tapping words does not blur it
              // (which closes and reopens the keyboard) or move its caret.
              if (isCoarsePointer()) {
                e.preventDefault();
              }
            }}
            // a keyboard dismissed with android's back button leaves the input
            // focused, and focus() on a focused input won't bring it back
            onClick={() =>
              focusWords(isCoarsePointer() && isInputElementFocused())
            }
          >
            <textarea
              id="wordsInput"
              aria-label="Typing input"
              aria-describedby="typingPrompt"
              disabled={
                !isTypingReady() ||
                getBrowserEngine().status().state !== "ready" ||
                getTestInitError() !== null
              }
              ref={(el) => (refs.wordsInput = el)}
              class={cn(
                "full-width pointer-events-none absolute -z-1 mx-auto block h-[1em] w-0 cursor-default resize-none overflow-hidden rounded-none border-none p-0 text-[1em] [caret-color:transparent] opacity-0 [contain:strict] outline-none [text-wrap-mode:nowrap]",
              )}
              style={{
                ...getWordsInputStyle(),
                // under 16px ios zooms the page in when the input is focused
                "font-size": `max(16px, ${getWordsFontSize(getConfig.fontSize)})`,
              }}
              autocomplete="off"
              autoCapitalize="off"
              inputMode="text"
              enterkeyhint="done"
              autocorrect="off"
              data-gramm="false"
              data-gramm_editor="false"
              data-enable-grammarly="false"
              data-bwignore
              data-1p-ignore
              data-lpignore="true"
              data-form-type="other"
              {...{ list: "autocompleteOff" }}
              spellcheck={false}
            ></textarea>
            <div
              id="typingPrompt"
              class="sr-only"
              aria-live="polite"
              aria-atomic="true"
            >
              {prompt()}
            </div>
            <OutOfFocusWarning />
            <Caret pace ref={(el) => (refs.paceCaret = el)} />
            <Caret ref={(el) => (refs.caret = el)} />
            <Words ref={(el) => (refs.words = el)} />
          </div>
          <CompositionDisplay />
          <Keymap />
          <RestartTestButton />
          <FinishZenButton />
          <SaveProgressButton />
          <EndTestButton />
          <LiveStatsTextBottom />
        </div>
      </div>
      {/* see holdKeyboardForRestart. 16px so ios doesn't zoom on focus */}
      <input
        ref={(el) => (refs.keyboardProxy = el)}
        type="text"
        aria-label="Keyboard restart input"
        class="pointer-events-none fixed top-0 left-0 size-px p-0 text-[16px] opacity-0"
        tabIndex={-1}
        aria-hidden="true"
        autocomplete="off"
        autoCapitalize="off"
        autocorrect="off"
      />
      <TestPageLifecycle input={refs.wordsInput} />
      <TypingEvents />
      <TestLoading />
      <ResultAnnouncement />
      <LazyResult />
      <GuestScores />
    </div>
  );
}
