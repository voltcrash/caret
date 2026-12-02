import type { Config } from "@caret/schemas/configs";
import type { BrowserContent } from "@caret/typing-engine/browser.client";
import { decodeText } from "@caret/typing-engine/text";
import { saveTypingPreview } from "#shared/config/typing-preview.client.ts";

/** Prepare the next reload without changing the live content/session. */
export function saveNextTypingPreview(
  config: Config,
  content: Pick<BrowserContent, "preview">,
  key: string,
  engineHash: string,
): void {
  // Never leave a consumed preview behind if preparation fails or is unsupported.
  const clear = (): void => {
    saveTypingPreview(config, 0, key, [], engineHash);
  };
  if (!["time", "words"].includes(config.mode) || config.funbox.length !== 0) {
    clear();
    return;
  }
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
  let words: string[];
  try {
    words = content.preview(seed).map(decodeText);
  } catch (error) {
    clear();
    throw error;
  }
  // One cookie write: the replacement overwrites the consumed preview.
  if (!saveTypingPreview(config, seed, key, words, engineHash)) clear();
}
