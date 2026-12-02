import type { Language, LanguageObject } from "@caret/schemas/languages";
import type { LayoutObject } from "@caret/schemas/layouts";
import { englishHash } from "virtual:english-hash";
import { isDevEnvironment } from "./env";
import { toHex } from "./strings";
import {
  createLanguageLoader,
  memoizeAsync,
} from "@caret/web-shared/languages";

// Capture originals before any later global patching.
const fetch = window.fetch;
const cryptoSubtle = window.crypto.subtle;

async function fetchJson<T>(url: string): Promise<T> {
  try {
    if (!url) throw new Error("No URL");
    const res = await fetch(url);
    if (res.ok) {
      if (!res.headers.get("content-type")?.startsWith("application/json")) {
        throw new Error("Content is not JSON");
      }
      return (await res.json()) as T;
    } else {
      throw new Error(`${res.status} ${res.statusText}`);
    }
  } catch (e) {
    console.error(`Error fetching JSON: ${url}`, e);
    throw e;
  }
}

export const cachedFetchJson = memoizeAsync(fetchJson, undefined, {
  maxEntries: 16,
});

export async function getLayout(layoutName: string): Promise<LayoutObject> {
  return await cachedFetchJson<LayoutObject>(`/layouts/${layoutName}.json`);
}

export async function getLanguageHash(
  lang: Language,
): Promise<string | undefined> {
  if (lang === "english") return englishHash;
  const { languageHashes } = await import("virtual:language-hashes");
  return languageHashes[lang];
}

/**
 * Content-addressed in production so the service worker can serve repeat
 * visits from cache without a network round trip.
 */
export function getLanguageUrl(lang: Language, hash?: string): string {
  const resolved = hash ?? (lang === "english" ? englishHash : undefined);
  const url = `/languages/${lang}.json`;
  return resolved === undefined ? url : `${url}?v=${resolved.slice(0, 16)}`;
}

const languageLoader = createLanguageLoader({
  maxEntries: 8,
  fetchJson,
  getUrl: async (lang) => getLanguageUrl(lang, await getLanguageHash(lang)),
  verify: async (lang, loaded) => {
    if (isDevEnvironment()) return;
    const expected = await getLanguageHash(lang);
    //check the content to make it less easy to manipulate
    const encoder = new TextEncoder();
    const data = encoder.encode(JSON.stringify(loaded, null, 0));
    const hashBuffer = await cryptoSubtle.digest("SHA-256", data);
    const hash = toHex(hashBuffer);
    if (hash !== expected) {
      throw new Error(
        "Integrity check failed. Try refreshing the page. If this error persists, please contact support.",
      );
    }
  },
});

export const getLanguage = languageLoader.getLanguage;

export const checkIfLanguageSupportsZipf =
  languageLoader.checkIfLanguageSupportsZipf;

export async function getCurrentLanguage(
  languageName: Language,
): Promise<LanguageObject> {
  return await getLanguage(languageName);
}
