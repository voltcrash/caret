import { createAppOwned } from "#app/application.ts";
import { scrollTape } from "./tape";
import { resetWordsScroll } from "./words-scroll";
import { updateWordWrapperClasses } from "./wrapper-classes";
import { lineJump } from "./line-jumping";
import { lineState, updateActiveWordGeometry } from "./line-state";
import { updateWordsInputPosition } from "./sizing";
import { setWordJoining } from "./joining";
import { createHintsNodes, joinOverlappingHints } from "./hints";
import {
  clearWordElements,
  findActiveWordElement,
  getWordElement,
  rememberActiveWordElement,
  getActiveWordElement,
  setClass,
} from "./elements";
import { peekConfig } from "#shared/config/store.ts";
import * as SlowTimer from "../../state/slow-timer";
import { getActiveWordIndex } from "#features/typing/state/active-word.ts";
import { getWordsElement as getWordsEl } from "#features/typing/state/test-dom.ts";
import * as Caret from "../../runtime/caret";
import * as CustomText from "../../runtime/content/custom-text";
import { findSingleActiveFunboxWithFunction } from "../../runtime/funbox/list";
import * as PaceCaret from "../../runtime/pace-caret";
import * as TestWords from "../../runtime/test/words";
import { appendInitialWordNodes, clearWordTemplates } from "./initial";
import { updateLiveWordNodes } from "./live";
import { createLetter, createNewlineSpacers } from "./letters";
import {
  cancelPendingAnimationFrame,
  cancelPendingAnimationFramesStartingWith,
  requestDebouncedAnimationFrame,
} from "#shared/utils/debounced-animation-frame.ts";

function activateInitialWord(): void {
  cancelPendingAnimationFrame("test-ui.updateActiveElement");
  const newActiveWord = getActiveWordElement();
  if (newActiveWord === null) {
    throw new Error("activeWord is null - can't update active element");
  }
  setClass(newActiveWord, "active", true);
  rememberActiveWordElement(newActiveWord);
  setClass(newActiveWord, "error", false);
  setClass(newActiveWord, "typed", false);
  setWordJoining(newActiveWord, false);
  updateActiveWordGeometry(newActiveWord);
  updateWordsInputPosition();
}

export function updateActiveElement(
  options:
    | { direction: "forward" | "back"; initial?: undefined }
    | { direction?: undefined; initial: true },
): void {
  if (options.initial) {
    activateInitialWord();
    return;
  }
  requestDebouncedAnimationFrame("test-ui.updateActiveElement", async () => {
    const { direction } = options;

    // Write every class before measuring, so a word change costs one layout.
    const previousActiveWord = findActiveWordElement();
    // in zen mode, because of the animation frame, previousActiveWord will be removed at this point, so check for null
    if (previousActiveWord !== null) {
      if (direction === "forward") {
        setClass(previousActiveWord, "typed", true);
        setWordJoining(previousActiveWord, true);
      } else if (direction === "back") {
        //
      }
      setClass(previousActiveWord, "active", false);
    }

    const newActiveWord = getActiveWordElement();
    if (newActiveWord === null) {
      throw new Error("activeWord is null - can't update active element");
    }

    setClass(newActiveWord, "active", true);
    rememberActiveWordElement(newActiveWord);
    setClass(newActiveWord, "error", false);
    setClass(newActiveWord, "typed", false);
    setWordJoining(newActiveWord, false);

    const previousActiveWordTop = previousActiveWord?.offsetTop ?? null;
    updateActiveWordGeometry(newActiveWord);

    if (previousActiveWordTop !== null) {
      const isTimedTest =
        peekConfig().mode === "time" ||
        (peekConfig().mode === "custom" &&
          CustomText.getLimitMode() === "time") ||
        (peekConfig().mode === "custom" && CustomText.getLimitValue() === 0);

      if (isTimedTest || !peekConfig().showAllLines) {
        const newActiveWordTop = newActiveWord.offsetTop;
        if (newActiveWordTop > previousActiveWordTop) {
          await lineJump(previousActiveWordTop);
        }
      }
    }

    if (peekConfig().tapeMode !== "off") {
      await scrollTape();
    }

    updateWordsInputPosition();
  });
}

function appendWordNodes(
  parent: HTMLElement | DocumentFragment,
  word: string,
  wordIndex: number,
): void {
  appendInitialWordNodes(
    parent,
    word,
    wordIndex,
    findSingleActiveFunboxWithFunction("getWordNode")?.functions.getWordNode,
  );
}

export function showWords(): void {
  clearWordElements();
  getWordsEl().replaceChildren();

  if (peekConfig().mode === "zen") {
    appendEmptyWordElement(0);
  } else {
    const words = document.createDocumentFragment();
    for (let i = 0; i < TestWords.words.length; i++) {
      const word = TestWords.words.get(i);
      if (word === undefined) continue; // won't happen, but ts complains
      appendWordNodes(words, word.display, i);
    }
    getWordsEl().append(words);
  }

  updateActiveElement({
    initial: true,
  });
  updateWordWrapperClasses();
  Caret.resetPosition(true);
  PaceCaret.resetCaretPosition();
}

export function appendEmptyWordElement(index: number): void {
  const word = document.createElement("div");
  word.className = "word";
  word.dataset["wordindex"] = `${index}`;
  word.append(createLetter("_", "invisible"));
  getWordsEl().append(word);
}

const renderState = createAppOwned(() => ({
  appendFrames: new Set<number>(),
  // because of the requestAnimationFrame, multiple calls to updateWordLetters
  // can be made before the actual update happens. This map keeps track of the
  // latest input for each word and is used in before-insert-text to
  // make sure the currently typed word will not overflow to the next line
  pendingWordData: new Map<number, string>(),
}));

export function addWord(
  word: string,
  wordIndex = TestWords.words.length - 1,
  immediate = false,
): void {
  // if the current active word is the last word, we need to NOT use raf
  // because other ui parts depend on the word existing
  if (immediate || getActiveWordIndex() === wordIndex - 1) {
    appendWordNodes(getWordsEl(), word, wordIndex);
  } else {
    const frame = requestAnimationFrame(() => {
      renderState().appendFrames.delete(frame);
      appendWordNodes(getWordsEl(), word, wordIndex);
    });
    renderState().appendFrames.add(frame);
  }
}

/** Latest input per word whose letters are still waiting for a frame. */
export function getPendingWordData(wordIndex: number): string | undefined {
  return renderState().pendingWordData.get(wordIndex);
}

export async function updateWordLetters({
  wordIndex,
  input,
  compositionData,
}: {
  wordIndex: number;
  input: string;
  compositionData: string;
}): Promise<void> {
  renderState().pendingWordData.set(wordIndex, input);
  requestDebouncedAnimationFrame(
    `test-ui.updateWordLetters.${wordIndex}`,
    async () => {
      renderState().pendingWordData.delete(wordIndex);
      const currentWord = TestWords.words.get(wordIndex)?.display;
      if (currentWord === undefined && peekConfig().mode !== "zen") {
        return;
      }
      const wordAtIndex = getWordElement(wordIndex);
      if (!wordAtIndex) return;
      const { hintIndices, newlineafter } = updateLiveWordNodes(wordAtIndex, {
        currentWord,
        input,
        compositionData,
        zen: peekConfig().mode === "zen",
        indicateTypos: peekConfig().indicateTypos,
        compositionDisplay: peekConfig().compositionDisplay,
        getWordNode:
          findSingleActiveFunboxWithFunction("getWordNode")?.functions
            .getWordNode,
      });

      if (hintIndices?.length) {
        const wordAtIndexLetters = Array.from(
          wordAtIndex.querySelectorAll<HTMLElement>("letter"),
        );
        let hints;
        if (peekConfig().indicateTypos === "both") {
          hints = createHintsNodes(
            hintIndices,
            wordAtIndexLetters,
            currentWord ?? "",
          );
        } else {
          hints = createHintsNodes(hintIndices, wordAtIndexLetters, input);
        }
        wordAtIndex.append(hints);
        const hintElements = wordAtIndex.getElementsByTagName("hint");
        await joinOverlappingHints(
          hintIndices,
          wordAtIndexLetters,
          hintElements,
        );
      }

      if (newlineafter) {
        wordAtIndex.after(createNewlineSpacers());
      }
      if (peekConfig().tapeMode !== "off") {
        void scrollTape();
      }
      if (peekConfig().mode === "zen" || SlowTimer.get()) {
        // because we block word jumps in before-insert-text
        // this check only needs to happen in zen mode
        // unless slow timer is on, then it needs to happen
        // because the word jump check is disabled
        if (!peekConfig().showAllLines) {
          const wordTopAfterUpdate = wordAtIndex.offsetTop;
          if (wordTopAfterUpdate > lineState.activeWordTop) {
            let jump = false;
            if (!lineState.lineTransition) {
              lineState.wordTopBeforeLineJump = wordTopAfterUpdate;
              jump = true;
            } else if (wordTopAfterUpdate > lineState.wordTopBeforeLineJump) {
              jump = true;
            }
            if (jump) await lineJump(lineState.activeWordTop);
          }
        }
      }
    }, //end of raf
  );
}

export function highlightBadWord(index: number): void {
  requestDebouncedAnimationFrame(`test-ui.highlightBadWord.${index}`, () => {
    setClass(getWordElement(index), "error", true);
  });
}

export function highlightAllLettersAsCorrect(wordIndex: number): void {
  requestDebouncedAnimationFrame(
    `test-ui.highlightAllLettersAsCorrect.${wordIndex}`,
    () => {
      const letters = Array.from(
        getWordElement(wordIndex)?.children ?? [],
      ) as HTMLElement[];
      for (const letter of letters ?? []) {
        setClass(letter, "correct", true);
      }
    },
  );
}

export function getActiveWordTopAndHeightWithDifferentData(data: string): {
  top: number;
  height: number;
} {
  const activeWord = getActiveWordElement();

  if (!activeWord) throw new Error("No active word element found");

  const lettersEls = Array.from(
    activeWord.querySelectorAll<HTMLElement>("letter"),
  );
  const domLettersCount = lettersEls.length;
  const nodes = [];
  for (let i = domLettersCount; i < data.length; i++) {
    const tempLetter = document.createElement("letter");
    const displayData = data[i] === " " ? "_" : data[i];
    tempLetter.textContent = displayData as string;
    nodes.push(tempLetter);
  }

  lettersEls[domLettersCount - 1]?.after(...nodes);

  const top = activeWord.offsetTop;
  const height = activeWord.offsetHeight;
  for (const node of nodes) {
    node.remove();
  }

  return { top, height };
}

export function clearWords(): void {
  clearWordElements();
  getWordsEl().replaceChildren();
}

export function disposeWordRendering(): void {
  resetWordsScroll();
  clearWordElements();
  clearWordTemplates();
  renderState().pendingWordData.clear();
  for (const frame of renderState().appendFrames) cancelAnimationFrame(frame);
  renderState().appendFrames.clear();
}

/** Synchronously project replayed pre-hydration input into `#words` before reveal. */
export function syncReplayedWords(
  activeIndex: number,
  getInput: (index: number) => string,
  isError: (index: number) => boolean,
): void {
  cancelPendingAnimationFramesStartingWith("test-ui");
  renderState().pendingWordData.clear();
  const getWordNode =
    findSingleActiveFunboxWithFunction("getWordNode")?.functions.getWordNode;
  for (let i = 0; i <= activeIndex; i++) {
    const el = getWordElement(i);
    const currentWord = TestWords.words.get(i)?.display;
    if (el === null || currentWord === undefined) continue;
    const input = i < activeIndex ? getInput(i).replace(/ $/, "") : getInput(i);
    updateLiveWordNodes(el, {
      currentWord,
      input,
      compositionData: "",
      zen: false,
      indicateTypos: peekConfig().indicateTypos,
      compositionDisplay: peekConfig().compositionDisplay,
      getWordNode,
    });
    setClass(el, "active", i === activeIndex);
    setClass(el, "typed", i < activeIndex);
    setClass(el, "error", i < activeIndex && isError(i));
    setWordJoining(el, i < activeIndex);
  }
  const activeWord = getWordElement(activeIndex);
  if (activeWord === null) return;
  rememberActiveWordElement(activeWord);
  const activeTop = activeWord.offsetTop;
  const firstTop = getWordElement(0)?.offsetTop ?? activeTop;
  if (activeTop > firstTop && !peekConfig().showAllLines) {
    let previousLineTop = activeTop;
    for (let i = activeIndex - 1; i >= 0; i--) {
      const top = getWordElement(i)?.offsetTop ?? activeTop;
      if (top < activeTop) {
        previousLineTop = top;
        break;
      }
    }
    if (previousLineTop > firstTop) {
      const wordsChildren = getWordsEl()
        .children as HTMLCollectionOf<HTMLElement>;
      let lastToRemove = -1;
      for (let i = wordsChildren.length - 1; i >= 0; i--) {
        const child = wordsChildren[i];
        if (
          child !== undefined &&
          Math.floor(child.offsetTop) < previousLineTop
        ) {
          lastToRemove = i;
          break;
        }
      }
      for (let i = lastToRemove; i >= 0; i--) {
        wordsChildren[i]?.remove();
      }
    }
    lineState.currentTestLine = 1;
  }
  updateActiveWordGeometry(activeWord);
  updateWordsInputPosition();
  Caret.updatePosition(true, activeIndex, true);
}
