import { Language } from "@caret/schemas/languages";
import { removeLanguageSize } from "@caret/web-shared/strings";
import { escapeRegExp } from "./misc";

export {
  capitalizeFirstLetterOfEachWord,
  removeLanguageSize,
  splitIntoCharacters,
} from "@caret/web-shared/strings";

export function camelCaseToWords(str: string): string {
  return str
    .replace(/([A-Z])/g, " $1")
    .trim()
    .toLowerCase();
}

export function capitalizeFirstLetter(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, "_");
}

type HighlightSegment = { text: string; matched: boolean };

/** Splits text into matched/unmatched segments, matching whole words only. */
export function highlightMatches(
  text: string,
  matches: string[],
): HighlightSegment[] {
  matches = matches.filter((match) => match !== "");
  if (matches.length === 0) return [{ text, matched: false }];

  const pattern = new RegExp(
    `(?<!\\p{L})(?:${matches.map(escapeRegExp).join("|")})(?!\\p{L})`,
    "gu",
  );

  const segments: HighlightSegment[] = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > end) {
      segments.push({ text: text.slice(end, match.index), matched: false });
    }
    segments.push({ text: match[0], matched: true });
    end = match.index + match[0].length;
  }
  if (end < text.length || segments.length === 0) {
    segments.push({ text: text.slice(end), matched: false });
  }
  return segments;
}

export function getLanguageDisplayString(
  language: Language,
  noSizeString = false,
): string {
  let out = "";
  if (noSizeString) {
    out = removeLanguageSize(language);
  } else {
    out = language;
  }
  return replaceUnderscoresWithSpaces(out);
}

export { cleanTypographySymbols } from "@caret/web-shared/strings";

/** Converts `\t`/`\n` escapes to tab / space+newline and unescapes `\\t`/`\\n`. */
export function replaceControlCharacters(textToClear: string): string {
  return textToClear.replace(/\\+[tn]/g, (match) => {
    if (match.length > 2) return match.slice(1);
    return match === "\\t" ? "\t" : " \n";
  });
}

// Hebrew, Arabic (incl. Supplement/Extended-A) and Arabic presentation forms.
const rtlPattern =
  /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/;
const directionNeutralEdges = /^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu;

function hasRTLCharacters(word: string): [boolean, number] {
  if (!word || word.length === 0) {
    return [false, 0];
  }

  const result = rtlPattern.exec(word);
  return [result !== null, result?.[0].length ?? 0];
}

const wordDirectionCache: Map<string, [boolean, number]> = new Map();
// Zen, custom text and infinite tests can produce unbounded distinct words.
const maxWordDirectionCacheSize = 1024;

export function clearWordDirectionCache(): void {
  wordDirectionCache.clear();
}

export function isWordRightToLeft(
  word: string | undefined,
  languageRTL: boolean,
  reverseDirection?: boolean,
): [boolean, boolean] {
  if (word === undefined || word.length === 0) {
    return reverseDirection ? [!languageRTL, false] : [languageRTL, false];
  }

  // Strip leading/trailing punctuation and whitespace so attached opposite-direction
  // punctuation like "word؟" or "،word" doesn't flip the direction detection
  // and if only punctuation/symbols/whitespace, use main language direction
  const core = word.replace(directionNeutralEdges, "");
  if (core.length === 0) {
    return reverseDirection ? [!languageRTL, false] : [languageRTL, false];
  }

  // cache by core to handle variants like "word" vs "word؟"
  const cached = wordDirectionCache.get(core);
  if (cached !== undefined) {
    return reverseDirection
      ? [!cached[0], false]
      : [cached[0], cached[1] === word.length];
  }

  const result = hasRTLCharacters(core);
  if (wordDirectionCache.size >= maxWordDirectionCacheSize) {
    // Maps iterate in insertion order; drop the oldest entry.
    wordDirectionCache.delete(wordDirectionCache.keys().next().value as string);
  }
  wordDirectionCache.set(core, result);

  return reverseDirection
    ? [!result[0], false]
    : [result[0], result[1] === word.length];
}

/** Same as `Array.from(text).length`, without allocating the array. */
export function countCodePoints(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    // A high surrogate followed by a low surrogate is one code point.
    if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    count++;
  }
  return count;
}

export function toHex(buffer: ArrayBuffer): string {
  const u8 = new Uint8Array(buffer);

  // Use native toHex if available (modern browsers / future runtimes)
  if (
    "toHex" in u8 &&
    typeof (u8 as { toHex?: unknown }).toHex === "function"
  ) {
    return (u8 as unknown as { toHex(): string }).toHex();
  }

  const hashArray = Array.from(u8);
  const hashHex = hashArray
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hashHex;
}

export function replaceUnderscoresWithSpaces(text: string): string {
  return text.replace(/_/g, " ");
}

export function replaceSpacesWithUnderscores(text: string): string {
  return text.replace(/ /g, "_");
}

// Export testing utilities for unit tests
export const __testing = {
  hasRTLCharacters,
  getWordDirectionCacheSize: (): number => wordDirectionCache.size,
  maxWordDirectionCacheSize,
};
