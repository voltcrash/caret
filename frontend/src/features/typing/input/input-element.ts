import {
  areTestElementsMounted,
  getKeyboardProxyElement,
  getWordsInputElement,
} from "#features/typing/state/test-dom.ts";
import { createAppOwned } from "#app/application.ts";
import { isCoarsePointer } from "#shared/utils/pointer.ts";

// Value owed to the textarea while one insertion is processed.
const held = createAppOwned(() => ({
  value: undefined as string | undefined,
}));

export function getInputElement(): HTMLTextAreaElement {
  return getWordsInputElement();
}

export function setInputElementValue(value: string): void {
  held().value = undefined;
  const input = getInputElement();
  const next = ` ${value}`;
  // Chromium updates style and layout on every assignment, even of the same
  // text. Browsers have usually inserted the typed character already.
  if (
    input.value === next &&
    input.selectionStart === next.length &&
    input.selectionEnd === next.length
  ) {
    return;
  }
  input.value = next;
}

/**
 * Reads see `value`, but the textarea is only written by the next
 * `setInputElementValue` or `releaseInputElementValue`.
 */
export function holdInputElementValue(value: string): void {
  held().value = value;
}

/** Writes a held value that nothing replaced. */
export function releaseInputElementValue(): void {
  const { value } = held();
  if (value !== undefined) setInputElementValue(value);
}

export function appendToInputElementValue(value: string): void {
  getInputElement().value += value;
}

export function getInputElementValue(): {
  inputValue: string;
  realInputValue: string;
} {
  const { value } = held();
  const realInputValue =
    value === undefined ? getInputElement().value : ` ${value}`;
  return { inputValue: realInputValue.slice(1), realInputValue };
}

export function moveInputElementCaretToTheEnd(): void {
  getInputElement().setSelectionRange(
    getInputElement().value.length,
    getInputElement().value.length,
  );
}

export function isInputElementFocused(): boolean {
  return (
    areTestElementsMounted() && document.activeElement === getInputElement()
  );
}

export function focusInputElement(preventScroll = false): void {
  getInputElement().focus({
    preventScroll,
  });
}

// ios only raises the keyboard for focus() inside a tap. restarting from the
// result screen focuses the words input after its fade, so a visible proxy
// takes the focus during the tap and hands it over (keyboard stays up)
export function holdKeyboardForRestart(): void {
  if (!isCoarsePointer()) return;
  getKeyboardProxyElement().focus({ preventScroll: true });
}

// on touch the keyboard is only up if the user focused the input (or the
// proxy) with a tap. focus() outside a tap focuses without a keyboard
export function isTouchKeyboardFocused(): boolean {
  return (
    areTestElementsMounted() &&
    (document.activeElement === getInputElement() ||
      document.activeElement === getKeyboardProxyElement())
  );
}

export function blurInputElement(): void {
  getInputElement().blur();
}
