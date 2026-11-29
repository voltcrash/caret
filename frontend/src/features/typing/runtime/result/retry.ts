import type { CompletedEvent } from "@caret/schemas/results";
import type { WebLog } from "@caret/typing-engine/text";
import { captureAccount, createAccountOwned } from "#app/account-scope.ts";
import { pendingResultSaves } from "#app/update-safety.ts";
import { showNoticeNotification } from "#shared/states/notifications.ts";
import { resultOutbox } from "../../history/outbox.client";

export const getRetrySavingState = createAccountOwned<RetrySaving>(() => ({
  completedEvent: null,
  eventLog: null,
  canRetry: false,
  draining: false,
  latestAttempt: 0,
}));
type RetrySaving = {
  completedEvent: CompletedEvent | null;
  eventLog: WebLog | null;
  canRetry: boolean;
  draining: boolean;
  latestAttempt: number;
};

export function isPermanentFailure(status: number): boolean {
  return [400, 422, 460, 461, 463, 464, 465, 466].includes(status);
}

export async function retrySavingResult(): Promise<void> {
  const account = captureAccount();
  const queue = resultOutbox();
  const state = getRetrySavingState();
  if (state.draining) return;
  if (pendingResultSaves() > 0) {
    showNoticeNotification(
      "A result save is still in progress. Try again shortly.",
    );
    return;
  }
  state.draining = true;
  try {
    await queue.load();
    if (
      !account.isCurrent() ||
      (queue.entries().length === 0 && state.completedEvent === null)
    ) {
      return;
    }
    // Most sign-ins have nothing to retry. Load the submitter only for actual work.
    const { saveResult } = await import("./saving");
    // An online save can enqueue while storage or the submitter is loading.
    if (!account.isCurrent() || pendingResultSaves() > 0) return;
    for (const entry of queue.entries()) {
      if (!account.isCurrent()) return;
      // The current test keeps its original online eligibility on retry.
      if (state.canRetry && entry.result.hash === state.completedEvent?.hash) {
        continue;
      }
      const response = await saveResult(
        { ...entry.result, offline: true },
        true,
        entry.eventLog,
        entry.result.hash,
      );
      if (
        response === null ||
        (!response.ok && !isPermanentFailure(response.status))
      ) {
        return;
      }
    }
    if (!account.isCurrent()) return;
    if (queue.entries().length === 0 && state.completedEvent === null) return;
    const { completedEvent, eventLog } = state;

    if (completedEvent === null) {
      showNoticeNotification(
        "Could not retry saving the result as the result no longer exists.",
        {
          durationMs: 5000,
          important: true,
        },
      );

      return;
    }

    if (!state.canRetry) {
      return;
    }

    const Result = await import("./screen");
    if (!account.isCurrent()) return;
    state.canRetry = false;
    Result.updateRetrySaving(false);

    showNoticeNotification("Retrying to save...");

    await saveResult(completedEvent, true, eventLog ?? undefined);
  } finally {
    state.draining = false;
  }
}
