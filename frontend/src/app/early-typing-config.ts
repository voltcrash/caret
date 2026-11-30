import type { Config } from "@caret/schemas/configs";
import { typedKeys } from "@caret/util/objects";

/**
 * Single source of truth for config defaults required to accept and replay
 * keystrokes captured against the SSR preview before hydration.
 */
export const EARLY_TYPING_REQUIRED_CONFIG = {
  layout: "default",
  difficulty: "normal",
  minWpm: "off",
  minAcc: "off",
  minBurst: "off",
  caretStyle: "default",
  stopOnError: "off",
  confidenceMode: "off",
  freedomMode: false,
  blindMode: false,
  hideExtraLetters: false,
  strictSpace: false,
  britishEnglish: false,
  lazyMode: false,
  quickEnd: false,
  showAllLines: false,
  indicateTypos: "off",
  highlightMode: "letter",
  typedEffect: "keep",
  oppositeShiftMode: "off",
  tapeMode: "off",
} as const satisfies Partial<Config>;

export function isEarlyTypingConfigCompatible(
  config: Config,
  isRtl: boolean,
): boolean {
  if ((config.mode !== "time" && config.mode !== "words") || isRtl) {
    return false;
  }
  if (config.funbox.length !== 0) return false;
  for (const key of typedKeys(EARLY_TYPING_REQUIRED_CONFIG)) {
    if (config[key] !== EARLY_TYPING_REQUIRED_CONFIG[key]) return false;
  }
  return true;
}
