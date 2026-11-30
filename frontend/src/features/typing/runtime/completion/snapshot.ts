import type { EventLog } from "@caret/typing-engine/text";
import { captureAccount } from "#app/account-scope.ts";
import { getAuthenticatedUser } from "#shared/auth-client.ts";
import { peekConfig } from "#shared/config/store.ts";
import { getCustomTextIndicator } from "#shared/states/core.ts";
import { getCurrentQuote } from "#shared/states/test.ts";
import { getBailedOut } from "#features/typing/state/run-flags.ts";
import { isRepeated } from "#features/typing/state/repeat.ts";
import {
  getIncompleteSeconds,
  getIncompleteTests,
  getRestartCount,
} from "#features/typing/state/incomplete-tests.ts";
import { buildEventLog, getTestSession } from "../events/data";
import * as CustomText from "../content/custom-text";
import { words } from "../test/words";

/** Capture once after finalization, before any module/animation await. */
export function captureCompletionSnapshot(log: EventLog): CompletionSnapshot {
  return {
    eventLog: buildEventLog(log),
    config: structuredClone(peekConfig()),
    quote: structuredClone(getCurrentQuote()),
    customText: structuredClone(CustomText.getData()),
    customIndicator: structuredClone(getCustomTextIndicator()),
    repeated: isRepeated() && peekConfig().mode !== "quote",
    bailedOut: getBailedOut(),
    incompleteTests: structuredClone(getIncompleteTests()),
    incompleteSeconds: getIncompleteSeconds(),
    restartCount: getRestartCount(),
    timestamp: Date.now(),
    failReason: getTestSession().getFinishReason() ?? "",
    words: words.get().map((word) => word.text),
    user: getAuthenticatedUser(),
    account: captureAccount(),
  };
}

export type CompletionSnapshot = {
  eventLog: ReturnType<typeof buildEventLog>;
  config: ReturnType<typeof peekConfig>;
  quote: ReturnType<typeof getCurrentQuote>;
  customText: ReturnType<typeof CustomText.getData>;
  customIndicator: ReturnType<typeof getCustomTextIndicator>;
  repeated: boolean;
  bailedOut: boolean;
  incompleteTests: ReturnType<typeof getIncompleteTests>;
  incompleteSeconds: number;
  restartCount: number;
  timestamp: number;
  failReason: string;
  words: string[];
  user: ReturnType<typeof getAuthenticatedUser>;
  account: ReturnType<typeof captureAccount>;
};
