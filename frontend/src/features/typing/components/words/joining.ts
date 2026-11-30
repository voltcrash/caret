import { setClass } from "./elements";
import { hasClassName } from "#shared/utils/cn.ts";
import { peekConfig } from "#shared/config/store.ts";
import { setIsJoiningScript } from "#features/typing/state/direction.ts";
import { setResultState } from "../../state/result";
import { getWordsElement as getWordsEl } from "#features/typing/state/test-dom.ts";

export function setJoiningClass(isEnabled: boolean): void {
  const joiningScript =
    isEnabled || peekConfig().mode === "custom" || peekConfig().mode === "zen";
  setIsJoiningScript(joiningScript);
  setClass(getWordsEl(), "joiningScript", joiningScript);
  setResultState("joiningScript", joiningScript);
}

function canBreak(wordEl: HTMLElement): boolean {
  if (peekConfig().typedEffect !== "dots") return false;
  if (hasClassName(wordEl.className, "broken-joining")) return false;

  const parent = wordEl.parentElement;
  return parent !== null && hasClassName(parent.className, "joiningScript");
}

function applyIfNeeded(wordEl: HTMLElement): void {
  if (!canBreak(wordEl)) return;

  const letters = Array.from(wordEl.querySelectorAll<HTMLElement>("letter"));
  const firstTop = Math.floor(letters[0]?.offsetTop ?? 0);
  const isWrapped = letters.some((l) => Math.floor(l.offsetTop) !== firstTop);

  if (!isWrapped) {
    const { width } = wordEl.getBoundingClientRect();
    Object.assign(wordEl.style, { width: `${width}px` });
    setClass(wordEl, "needs-wrap", false);
  } else {
    Object.assign(wordEl.style, { width: "" });
    setClass(wordEl, "needs-wrap", true);
  }
  setClass(wordEl, "broken-joining", true);
}

function reset(wordEl: HTMLElement): void {
  if (!hasClassName(wordEl.className, "broken-joining")) return;
  setClass(wordEl, "broken-joining", false);
  setClass(wordEl, "needs-wrap", false);
  Object.assign(wordEl.style, { width: "" });
}

export function setWordJoining(
  wordEl: HTMLElement,
  joiningBroken: boolean,
): void {
  joiningBroken ? applyIfNeeded(wordEl) : reset(wordEl);
}

export function updateWordJoining(key: string, wordsEl: HTMLElement): void {
  const words = Array.from(
    wordsEl.querySelectorAll<HTMLElement>(".word.typed"),
  );

  const shouldReset =
    !hasClassName(wordsEl.className, "joiningScript") ||
    peekConfig().typedEffect !== "dots" ||
    key === "fontFamily" ||
    key === "fontSize";

  if (shouldReset) {
    words.forEach(reset);
  }
  words.forEach(applyIfNeeded);
}
