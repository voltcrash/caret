import { captureAccount } from "#app/account-scope.ts";
import { captureTypingResult } from "../../scope";
import { operation } from "../../../../data/operations";
import { trackResultSave } from "#app/update-safety.ts";
import { resultOutbox } from "../../history/outbox.client";
import type { OperationResponse } from "../../../../data/operation-types";
import type { OperationResult } from "../../../../data/operation-result";

import {
  showNoticeNotification,
  showErrorNotification,
  showSuccessNotification,
} from "#shared/states/notifications.ts";

import * as DB from "#shared/db.ts";

import { getResultVisible } from "#shared/states/test.ts";

import { hashResult } from "@caret/web-shared/result-hash";
import { getRetrySavingState, isPermanentFailure } from "./retry";

import { CompletedEvent } from "@caret/schemas/results";
import type { WebLog } from "@caret/typing-engine/text";
import { encodeEventLog } from "./event-log-transport";

import { SavedResult } from "#shared/constants/default-snapshot.ts";

import { trackAccountWork } from "#shared/states/header.ts";
import { peekConfig } from "#shared/config/store.ts";

/** `eventLog` is the log the result was scored from; the server replays it. */
export async function saveResult(
  completedEvent: CompletedEvent,
  isRetrying: boolean,
  eventLog?: WebLog,
  queuedHash?: string,
): Promise<null | OperationResult<OperationResponse<"results.add">>> {
  // The retry copy persists while the upload runs; the save settles only after
  // both, so outbox draining and acknowledgement never overtake the enqueue.
  const retryCopy: RetryCopy = {
    persisted: Promise.resolve(),
    settled: false,
  };
  return await trackResultSave(
    trackAccountWork(async () => {
      try {
        return await saveResultInternal(
          completedEvent,
          isRetrying,
          retryCopy,
          eventLog,
          queuedHash,
        );
      } finally {
        await retryCopy.persisted;
      }
    }),
  );
}

type RetryCopy = { persisted: Promise<void>; settled: boolean };

async function saveResultInternal(
  completedEvent: CompletedEvent,
  isRetrying: boolean,
  retryCopy: RetryCopy,
  eventLog?: WebLog,
  queuedHash?: string,
): Promise<null | OperationResult<OperationResponse<"results.add">>> {
  const account = captureAccount();
  const state = getRetrySavingState();
  const attempt = !isRetrying ? ++state.latestAttempt : state.latestAttempt;
  const ownsRetry = (): boolean =>
    queuedHash === undefined && attempt === state.latestAttempt;
  const presentation =
    queuedHash === undefined
      ? captureTypingResult()
      : { isCurrent: () => false };
  const queue = resultOutbox();
  if (!peekConfig().resultSaving) {
    showErrorNotification("Result not saved: disabled by user", {
      durationMs: 3000,
      customTitle: "Notice",
      important: true,
    });
    return null;
  }

  const result = structuredClone(completedEvent);

  if (result.testDuration > 122) {
    result.chartData = "toolong";
    result.keySpacing = "toolong";
    result.keyDuration = "toolong";
  }
  const unhashed: Omit<CompletedEvent, "hash"> & { hash?: string } = result;
  delete unhashed.hash;
  result.hash = await hashResult(result);
  const pendingHash = queuedHash ?? result.hash;
  // Compress and upload while IndexedDB persists the retry copy.
  const encoding =
    eventLog === undefined ? undefined : encodeEventLog(eventLog, result);
  if (!isRetrying) {
    retryCopy.persisted = queue
      .add({
        result,
        ...(eventLog === undefined ? {} : { eventLog }),
      })
      .catch(() => {
        // A settled result needs no tab kept open.
        if (account.isCurrent() && !retryCopy.settled) {
          showNoticeNotification(
            "Browser storage unavailable: keep this tab open until the result saves.",
          );
        }
      });
    if (!account.isCurrent()) return null;
    // A newer completion owns the live retry slot; earlier work remains in
    // the durable queue and follows historical/offline submission rules.
    if (ownsRetry()) {
      state.completedEvent = null;
      state.eventLog = null;
      state.canRetry = false;
    }
  }
  const encodedLog = await encoding;
  if (!account.isCurrent()) return null;

  let response: OperationResult<OperationResponse<"results.add">>;
  try {
    response = await operation("results.add", {
      body:
        encodedLog === undefined
          ? { result, acknowledgeDuplicate: true }
          : { result, eventLog: encodedLog, acknowledgeDuplicate: true },
    });
  } catch (error) {
    if (!account.isCurrent()) return null;
    throw error;
  }
  // Saved or rejected for good: no retry copy is needed.
  retryCopy.settled = response.ok || isPermanentFailure(response.status);
  // Retry and acknowledgement act on the queue entry; publish the outcome
  // only once the retry copy is durable.
  await retryCopy.persisted;
  const Result = await import("./screen");
  if (!account.isCurrent()) return response;

  if (!response.ok) {
    if (isPermanentFailure(response.status)) {
      await queue.remove(pendingHash).catch(() => undefined);
      if (!account.isCurrent()) return response;
      if (state.completedEvent?.hash === pendingHash) {
        state.completedEvent = null;
        state.eventLog = null;
        state.canRetry = false;
      }
    }
    //only allow retry if status is not in this list
    if (!isPermanentFailure(response.status) && ownsRetry()) {
      state.canRetry = true;
      if (presentation.isCurrent()) Result.updateRetrySaving(true);
      if (!isRetrying) {
        state.completedEvent = result;
        state.eventLog = eventLog ?? null;
      }
    }
    console.log("Error saving result", result);
    if (response.message === "Old key data format") {
      response.message =
        "Old key data format. Please refresh the page to download the new update. If the problem persists, please contact support.";
    }
    if (/"result\..+" is (not allowed|required)/gi.test(response.message)) {
      response.message =
        "Looks like your result data is using an incorrect schema. Please refresh the page to download the new update. If the problem persists, please contact support.";
    }
    showErrorNotification("Failed to save result", { operation: response });
    return response;
  }

  const data = response.data;
  await queue.remove(pendingHash).catch(() => undefined);
  if (!account.isCurrent()) return response;
  if (state.completedEvent?.hash === pendingHash) {
    if (ownsRetry()) {
      state.completedEvent = null;
      state.eventLog = null;
      state.canRetry = false;
    }
  }
  if (presentation.isCurrent()) Result.updateSavedResultId(data.insertedId);
  if (data.alreadySaved) {
    await Promise.all([
      DB.initSnapshot(),
      (await import("../../../../data/collections/results")).refetchResults(),
    ]);
    return response;
  }

  const localDataToSave: DB.SaveLocalResultData = {};

  if (data.xp !== undefined) {
    localDataToSave.xp = data.xp;
    if (presentation.isCurrent() && getResultVisible()) {
      localDataToSave.xpBreakdown = data.xpBreakdown;
    }
  }

  if (data.streak !== undefined) {
    localDataToSave.streak = data.streak;
  }

  if (data.insertedId !== undefined) {
    const snapshotResult: SavedResult = Object.assign(structuredClone(result), {
      _id: data.insertedId,
      verification: data.verification,
    });
    if (data.isPb !== undefined && data.isPb) {
      snapshotResult.isPb = true;
    }
    localDataToSave.result = snapshotResult;
  }

  if (data.isPb !== undefined && data.isPb) {
    // The server compares the matching settings; the local PB cache may be empty.
    if (presentation.isCurrent()) {
      void Result.showConfetti();
      Result.showCrown("normal");
    }

    localDataToSave.isPb = true;
  } else if (presentation.isCurrent()) {
    Result.showErrorCrownIfNeeded();
  }

  if (presentation.isCurrent()) {
    Result.updateDailyLeaderboardRank(data.dailyLeaderboardRank);
    Result.updateRetrySaving(false);
  }
  if (isRetrying) {
    showSuccessNotification("Result saved", { important: true });
  }
  DB.saveLocalResult(localDataToSave);
  return response;
}

export async function discardPendingResults(): Promise<void> {
  await resultOutbox().clear();
  const state = getRetrySavingState();
  state.completedEvent = null;
  state.eventLog = null;
  state.canRetry = false;
  (await import("./screen")).updateRetrySaving(false);
}
