import {
  updateActiveElement,
  showWords,
  updateWordLetters,
  highlightBadWord,
  highlightAllLettersAsCorrect,
} from "./rendering";
import { lineState } from "./line-state";
import { focusWords } from "./focus";
import { scrollToCenterOrTop } from "./dimensions";
import { setClass } from "./elements";
import * as Numbers from "@caret/util/numbers";
import { animateAsync } from "#shared/anim.ts";
import { peekConfig } from "#shared/config/store.ts";
import * as SoundController from "#shared/controllers/sound-controller.ts";
import * as ThemeController from "#shared/controllers/theme-controller.ts";
import { highlight } from "#features/typing/state/keymap.ts";
import { isTouchKeyboardFocused } from "#features/typing/input/input-element.ts";
import * as CompositionState from "#shared/states/composition.ts";
import * as ConnectionState from "#shared/states/connection.ts";
import { skipBreakdownEvent } from "#shared/states/header.ts";
import { getResultElement } from "../../state/result";
import { setTestFocusState } from "#shared/states/test.ts";
import { getActiveWordIndex } from "#features/typing/state/active-word.ts";
import { setCurrentLiveStats } from "#features/typing/state/live-stats.ts";
import { setCompositionText } from "#features/typing/state/composition.ts";
import {
  getWordsElement as getWordsEl,
  getTypingTestElement,
} from "#features/typing/state/test-dom.ts";
import { setWordsInputStyle } from "../../state/words-layout";
import * as Caret from "../../runtime/caret";
import { getCurrentInput, getInputForWord } from "../../runtime/events/data";
import { getLiveCachedAccuracy } from "../../runtime/events/live-cache";
import * as Focus from "../../runtime/focus";
import * as LayoutfluidFunboxTimer from "../../runtime/funbox/layoutfluid-funbox-timer";
import * as TestWords from "../../runtime/test/words";
import { cancelPendingAnimationFramesStartingWith } from "#shared/utils/debounced-animation-frame.ts";
import * as Misc from "#shared/utils/misc.ts";
import { isCoarsePointer } from "#shared/utils/pointer.ts";
import { isReplayingEarlyTyping } from "../../state/early-replay";
import * as MonkeyPower from "../MonkeyPower";

// this means input, delete or composition
function afterAnyTestInput(
  type: "textInput" | "delete" | "compositionUpdate",
  correctInput: boolean | null,
  wordIndex = getActiveWordIndex(),
): void {
  if (!isReplayingEarlyTyping()) {
    if (type === "textInput" || type === "compositionUpdate") {
      if (
        correctInput === true ||
        peekConfig().playSoundOnError === "off" ||
        peekConfig().blindMode
      ) {
        void SoundController.playClick();
      } else {
        void SoundController.playError();
      }
    } else if (type === "delete") {
      void SoundController.playClick();
    }
  }

  const acc = Numbers.roundTo2(getLiveCachedAccuracy());
  if (!isNaN(acc)) {
    setCurrentLiveStats({ acc });
  }

  if (peekConfig().keymapMode === "next") {
    const keyToHighlight =
      TestWords.words.get(wordIndex)?.textWithCommit[
        getInputForWord(wordIndex).length
      ];
    if (keyToHighlight !== undefined) {
      highlight(keyToHighlight);
    }
  }

  Focus.set(true);
  Caret.stopAnimation();
  Caret.updatePosition(false, wordIndex);
}

export function afterTestTextInput(
  correct: boolean,
  inputOverride?: string,
  goingToNextWord = false,
  wordIndex = getActiveWordIndex(),
): void {
  void MonkeyPower.addPower(correct);

  let input = inputOverride ?? getInputForWord(wordIndex);
  if (goingToNextWord) {
    input = input.replace(/ $/, "");
  }

  void updateWordLetters({
    input,
    wordIndex,
    compositionData: CompositionState.getData(),
  });

  afterAnyTestInput("textInput", correct, wordIndex);
}

export function afterTestCompositionUpdate(): void {
  const wordIndex = getActiveWordIndex();
  void updateWordLetters({
    input: getInputForWord(wordIndex),
    wordIndex,
    compositionData: CompositionState.getData(),
  });
  // correct needs to be true to get the normal click sound
  afterAnyTestInput("compositionUpdate", true, wordIndex);
}

export function afterTestDelete(): void {
  const wordIndex = getActiveWordIndex();
  void updateWordLetters({
    input: getInputForWord(wordIndex),
    wordIndex,
    compositionData: CompositionState.getData(),
  });
  afterAnyTestInput("delete", null, wordIndex);
}

export function beforeTestWordChange(
  direction: "forward",
  correct: boolean,
  wordIndex?: number,
): void;

export function beforeTestWordChange(
  direction: "back",
  correct: null,
  wordIndex?: number,
): void;

export function beforeTestWordChange(
  direction: "forward" | "back",
  correct: boolean | null,
  wordIndex = getActiveWordIndex(),
): void {
  if (direction === "back") {
    void updateWordLetters({
      input: getInputForWord(wordIndex),
      wordIndex,
      compositionData: CompositionState.getData(),
    });
  }

  if (direction === "forward") {
    if (peekConfig().blindMode) {
      highlightAllLettersAsCorrect(wordIndex);
    } else if (correct === false) {
      highlightBadWord(wordIndex);
    }
  }
}

export async function afterTestWordChange(
  direction: "forward" | "back",
  lastBurst?: number | null,
): Promise<void> {
  // A pending input move would measure the new word before its line scrolls.
  Caret.getCaret().cancelPendingMove();
  updateActiveElement({
    direction,
  });
  Caret.updatePosition();

  if (lastBurst !== null && Numbers.isSafeNumber(lastBurst)) {
    setCurrentLiveStats({ burst: Math.round(lastBurst) });
  }

  if (peekConfig().keymapMode === "next") {
    const keyToHighlight =
      TestWords.words.getCurrent()?.textWithCommit[getCurrentInput().length];
    if (keyToHighlight !== undefined) {
      highlight(keyToHighlight);
    }
  }

  if (direction === "forward") {
    //
  } else if (direction === "back") {
    if (peekConfig().mode === "zen") {
      // because we need to delete newline, beforenewline and afternewline elements which dont have wordindex attributes
      // we need to do this loop thingy and delete all elements after the active word
      const activeIndex = getActiveWordIndex();
      let active: Element | undefined;
      for (const child of getWordsEl().children) {
        const attr = child.getAttribute("data-wordindex");
        if (attr !== null && parseInt(attr, 10) === activeIndex) {
          active = child;
          break;
        }
      }
      while (active?.nextElementSibling) active.nextElementSibling.remove();
    }
  }
}

export function onTestStart(): void {
  Focus.set(true);
  setCurrentLiveStats({
    wpm: 0,
    acc: 100,
    raw: 0,
    burst: 0,
    seconds: 0,
  });
}

function getRestartAnimationTime(noAnim: boolean): number {
  return noAnim ? 0 : Misc.applyReducedMotion(125);
}

export async function fadeOutForRestart(
  source: "testPage" | "resultPage",
  noAnim: boolean,
): Promise<void> {
  const el =
    source === "resultPage" ? getResultElement() : getTypingTestElement();
  const duration = getRestartAnimationTime(noAnim);
  if (duration === 0) {
    if (el !== undefined) el.style.opacity = "0";
    return;
  }
  await animateAsync(el, {
    opacity: 0,
    duration,
  });
}

export async function fadeInAfterRestart(noAnim: boolean): Promise<void> {
  const typingTestEl = getTypingTestElement();
  const duration = getRestartAnimationTime(noAnim);
  if (duration === 0) {
    setClass(typingTestEl, "hidden", false);
    typingTestEl.style.opacity = "1";
    return;
  }
  await animateAsync(typingTestEl, {
    opacity: [0, 1],
    onBegin: () => {
      setClass(typingTestEl, "hidden", false);
    },
    duration,
  });
}

export function onTestRestart(source: "testPage" | "resultPage"): void {
  setClass(getResultElement(), "hidden", true);
  Object.assign(getTypingTestElement().style, { opacity: "0" });
  setClass(getTypingTestElement(), "hidden", false);
  setWordsInputStyle((previous) => ({ ...previous, left: "0" }));
  Focus.set(false);
  setCurrentLiveStats({
    wpm: undefined,
    acc: undefined,
    raw: undefined,
    burst: undefined,
    seconds: undefined,
  });
  LayoutfluidFunboxTimer.instantHide();
  // force blur drops the keyboard on iOS (refocus without a gesture won't reopen it),
  // so on touch keep the input focused; value was already reset in test-logic restart.
  // without a keyboard up (first load), stay unfocused so the tap to type hint shows
  if (!isCoarsePointer()) {
    focusWords(true);
  } else if (isTouchKeyboardFocused()) {
    focusWords();
  } else {
    scrollToCenterOrTop(getTypingTestElement());
  }
  MonkeyPower.reset();
  Caret.resetPosition();

  if (!ConnectionState.get()) {
    ConnectionState.showOfflineBanner();
  }

  if (source === "resultPage") {
    if (peekConfig().randomTheme !== "off") {
      void ThemeController.randomizeTheme();
    }
    skipBreakdownEvent.dispatch();
  }

  lineState.currentTestLine = 0;
  lineState.currentLinesJumping = 0;
  lineState.lineTransition = false;
  if (peekConfig().compositionDisplay === "below") {
    setCompositionText(" ");
  }
  void SoundController.clearAllSounds();
  cancelPendingAnimationFramesStartingWith("test-ui");
  showWords();
}

export function onTestFinish(): void {
  Caret.hide();
  setTestFocusState("focused");
  if (peekConfig().playSoundOnClick === "16") {
    void SoundController.playFartReverb();
  }
}
