import { onCleanup, onMount } from "solid-js";

import { getActiveWordIndex } from "#features/typing/state/active-word.ts";
import { getLastEventLog } from "#features/typing/state/event-log.ts";
import { enable as glarsesMode } from "#features/typing/state/glarses-mode.ts";

import { useSoundEvents } from "../../ts/controllers/sound-controller";
import { getBrowserEngine } from "../../ts/engine/owner.client";
import { addToGlobal } from "../../ts/utils/misc";
import { useChallengeEvents } from "./runtime/challenge-controller";
import { usePractiseEvents } from "./runtime/content/practise-words";
import { buildEventLog, getTestSession } from "./runtime/events/data";
import { useFunboxEvents } from "./runtime/funbox/funbox";
import { useEngineInputProjection } from "./runtime/input-projection.client";
import { initializeTypingState } from "./runtime/long-test";
import { usePaceCaretEvents } from "./runtime/pace-caret";
import { useQuoteEvents } from "./runtime/quotes-controller";
import { useTestLogicEvents } from "./runtime/test/logic";
import * as TestTimer from "./runtime/test/timer";
import { useTtsEvents } from "./runtime/tts";

/** Session subscriptions belong to the mounted typing leaf. */
export function TypingRuntime(): null {
  initializeTypingState();
  useEngineInputProjection();
  useChallengeEvents();
  useQuoteEvents();
  useSoundEvents();
  useFunboxEvents();
  usePaceCaretEvents();
  usePractiseEvents();
  useTestLogicEvents();
  useTtsEvents();
  onMount(() => {
    onCleanup(
      addToGlobal({
        glarsesMode,
        enableTimerDebug: TestTimer.enableTimerDebug,
        toggleSmoothedBurst: async () => {
          const { toggleSmoothedBurst } =
            await import("./runtime/result/chart-data");
          toggleSmoothedBurst();
        },
        lastEventLog: getLastEventLog,
        ...(import.meta.env.CARET_ENGINE_PROOF
          ? {
              engineMigrationMemory: () =>
                getBrowserEngine().api().memoryBytes(),
              engineMigrationState: () => ({
                wordIndex: getActiveWordIndex(),
                reason: getTestSession().getFinishReason(),
              }),
            }
          : {}),
        currentEventLog: buildEventLog,
      }),
    );
  });
  return null;
}
