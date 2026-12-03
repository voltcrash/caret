import type { LayoutObject } from "@caret/schemas/layouts";
export type LayoutModifiers = {
  code: string;
  shift: boolean;
  altGr: boolean;
  capsLock: boolean;
  key?: string;
};
const punctuationOrSymbol = /[\p{P}\p{S}]/u;

const ANSI_CODES: readonly string[] = [
  "Backquote",
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5",
  "Digit6",
  "Digit7",
  "Digit8",
  "Digit9",
  "Digit0",
  "Minus",
  "Equal",
  "KeyQ",
  "KeyW",
  "KeyE",
  "KeyR",
  "KeyT",
  "KeyY",
  "KeyU",
  "KeyI",
  "KeyO",
  "KeyP",
  "BracketLeft",
  "BracketRight",
  "Backslash",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyF",
  "KeyG",
  "KeyH",
  "KeyJ",
  "KeyK",
  "KeyL",
  "Semicolon",
  "Quote",
  "KeyZ",
  "KeyX",
  "KeyC",
  "KeyV",
  "KeyB",
  "KeyN",
  "KeyM",
  "Comma",
  "Period",
  "Slash",
  "Space",
];
const ISO_CODES: readonly string[] = [
  "Backquote",
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5",
  "Digit6",
  "Digit7",
  "Digit8",
  "Digit9",
  "Digit0",
  "Minus",
  "Equal",
  "KeyQ",
  "KeyW",
  "KeyE",
  "KeyR",
  "KeyT",
  "KeyY",
  "KeyU",
  "KeyI",
  "KeyO",
  "KeyP",
  "BracketLeft",
  "BracketRight",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyF",
  "KeyG",
  "KeyH",
  "KeyJ",
  "KeyK",
  "KeyL",
  "Semicolon",
  "Quote",
  "Backslash",
  "IntlBackslash",
  "KeyZ",
  "KeyX",
  "KeyC",
  "KeyV",
  "KeyB",
  "KeyN",
  "KeyM",
  "Comma",
  "Period",
  "Slash",
  "Space",
];

export function getCharFromLayout(
  layout: Omit<LayoutObject, "type"> & { type: "ansi" | "iso" | "matrix" },
  event: LayoutModifiers,
): string | null {
  function emulatedLayoutGetVariant(
    modifiers: LayoutModifiers,
    keyVariants: string[],
  ): string | undefined {
    let isCapitalized = modifiers.shift;
    const altGrIndex = modifiers.altGr && keyVariants.length > 2 ? 2 : 0;
    const variants =
      (keyVariants[altGrIndex] ?? "") + (keyVariants[altGrIndex + 1] ?? "");
    if (modifiers.capsLock && !punctuationOrSymbol.test(variants)) {
      isCapitalized = !modifiers.shift;
    }

    const altVersion = keyVariants[(isCapitalized ? 1 : 0) + altGrIndex] ?? "";
    const nonAltVersion = keyVariants[isCapitalized ? 1 : 0] ?? "";
    const defaultVersion = keyVariants[0];

    return altVersion || nonAltVersion || defaultVersion;
  }

  const keyEventCodes =
    layout.type === "iso"
      ? ISO_CODES
      : layout.type === "ansi" || layout.type === "matrix"
        ? ANSI_CODES
        : [];
  const mapIndex = keyEventCodes.indexOf(event.code);
  if (mapIndex === -1) return null;

  const layoutKeys = layout.keys;

  const layoutMap = layoutKeys.row1
    .concat(layoutKeys.row2)
    .concat(layoutKeys.row3)
    .concat(layoutKeys.row4)
    .concat(layoutKeys.row5);

  const charVariant = emulatedLayoutGetVariant(
    event,
    layoutMap[mapIndex] ?? [],
  );
  if (charVariant !== undefined) {
    return charVariant;
  } else {
    return null;
  }
}
