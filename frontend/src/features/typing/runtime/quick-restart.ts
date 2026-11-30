import type { CustomTextSettings } from "@caret/schemas/results";
import { type Config, projectEngineConfig } from "@caret/typing-engine/config";
import {
  enginePolicy,
  enginePolicyReady,
} from "#shared/engine/policy.client.ts";

/** Undefined until native policies load; loading UI must not infer a restriction. */
export function canQuickRestart(
  mode: Config["mode"],
  words: number,
  time: number,
  custom: CustomTextSettings,
  customIsLong: boolean,
): boolean | undefined {
  if (!enginePolicyReady()) {
    return undefined;
  }
  return enginePolicy({
    op: "quickRestart",
    config: projectEngineConfig({ mode, words, time }),
    limit: custom.limit,
    customIsLong,
  }).result;
}
