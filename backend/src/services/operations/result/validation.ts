import * as ResultDAL from "../../../dal/result";

import { omit } from "../../../utils/misc";
import { legacyHash as objectHash } from "@caret/web-shared/legacy-hash";
import { resultAuditSummary } from "../../../utils/result";
import Logger from "../../../utils/logger";

import ApiError from "../../../utils/error";
import { isTestTooShort } from "../../../utils/validation";
import {
  TELEMETRY_CUTOFF_SECONDS,
  getResultFailure,
  getKeyDataFailure,
  getBotFailure,
  getTimingFingerprint,
  matchesTimingFingerprint,
  verifyEventLog,
} from "../../../anticheat/index";
import ResultStatusCodes from "../../../constants/result-status-codes";
import { purgeUserFromDailyLeaderboards } from "../../../dal/daily-leaderboards";
import * as UserDAL from "../../../dal/user";
import * as WeeklyXpLeaderboard from "../../../dal/weekly-xp-leaderboard";

import { addImportantLog, addLog } from "../../../dal/logs";
import { AddResultRequest } from "@caret/contracts/results";
import { KeyStats } from "@caret/schemas/results";
import { isSafeNumber, roundTo2, stdDev } from "@caret/util/numbers";

import type { ServiceContext, OperationInput } from "../../context";
import { runServerAudit } from "../../../anticheat/audit";
import { tryCatch } from "@caret/util/trycatch";

import type { ValidatedSubmission } from "./context";
import { hashedPayload, storedSubmissionHashes } from "./identity";
export async function validateSubmission(
  context: ServiceContext,
  input: OperationInput<undefined, AddResultRequest>,
  checkedHashes?: ReturnType<typeof storedSubmissionHashes>,
): Promise<ValidatedSubmission | ApiError> {
  const { uid } = context.actor;

  // Independent of the user row; read both in one round trip.
  const lastResultTimestampRead = tryCatch(
    ResultDAL.getLastOnlineResultTimestamp(uid, input.body.result.client),
  );
  const user = await UserDAL.getUser(uid, "add result");

  if (user.needsToChangeName) {
    throw new ApiError(
      403,
      "Please change your name before submitting a result",
    );
  }

  // Each optimistic retry starts from the original client payload/hash.
  const completedEvent = structuredClone(input.body.result);
  completedEvent.uid = uid;
  const profile = user;
  const offline = completedEvent.offline === true;
  if (
    offline &&
    (completedEvent.timestamp < Date.now() - 30 * 86400000 ||
      completedEvent.timestamp > Date.now() + 1000)
  ) {
    throw new ApiError(400, "Offline results must be within the last 30 days");
  }

  // An offline completion time comes from the device. Both this submission and
  // cumulative recorded typing time must fit within the account's lifetime at
  // receipt, preventing unbounded offline timeTyping inflation.
  if (offline) {
    const accountAgeMs = Date.now() - (user.addedAt ?? 0) + 1000;
    const activeDuration = Math.max(
      0,
      completedEvent.testDuration - (completedEvent.afkDuration ?? 0),
    );
    const cumulativeTypingMs = ((user.timeTyping ?? 0) + activeDuration) * 1000;
    if (
      completedEvent.testDuration * 1000 > accountAgeMs ||
      cumulativeTypingMs > accountAgeMs
    ) {
      throw new ApiError(400, "Offline result duration exceeds account age");
    }
  }

  if (isTestTooShort(completedEvent)) {
    const status = ResultStatusCodes.TEST_TOO_SHORT;
    throw new ApiError(status.code, status.message);
  }

  if (user.lbOptOut !== true && completedEvent.acc < 75) {
    throw new ApiError(400, "Accuracy too low");
  }

  const resulthash = completedEvent.hash;
  const objectToHash = hashedPayload(input.body.result, uid);
  const storedHashes =
    checkedHashes ?? storedSubmissionHashes(input.body.result, uid);
  const [submissionHash] = storedHashes;
  if (context.configuration.results.objectHashCheckEnabled) {
    const serverhash = objectHash(objectToHash);
    // Older web clients hashed before the client discriminator existed.
    const legacyWebHash =
      serverhash !== resulthash && completedEvent.client === "web"
        ? objectHash(omit(objectToHash, ["client"]))
        : undefined;
    if (serverhash !== resulthash && legacyWebHash !== resulthash) {
      await addLog(
        "incorrect_result_hash",
        {
          serverhash,
          resulthash,
          result: resultAuditSummary(completedEvent),
        },
        uid,
      );
      const status = ResultStatusCodes.RESULT_HASH_INVALID;
      return new ApiError(status.code, "Incorrect result hash");
    }
  } else {
    Logger.warning("Object hash check is disabled, skipping hash check");
  }

  // Retained queues may retry results saved under legacy hashes; match those
  // too, before progression. The client hash passed the check above. Hashes
  // the duplicate acknowledgement already looked up need no second query.
  const uncheckedHashes =
    checkedHashes === undefined
      ? [...storedHashes, resulthash]
      : checkedHashes.includes(resulthash)
        ? []
        : [resulthash];
  if (
    uncheckedHashes.length > 0 &&
    (await ResultDAL.hasSubmissionHash(uid, uncheckedHashes))
  ) {
    const status = ResultStatusCodes.DUPLICATE_RESULT;
    throw new ApiError(status.code, "Duplicate result");
  }

  if (completedEvent.funbox.length !== new Set(completedEvent.funbox).size) {
    throw new ApiError(400, "Duplicate funboxes");
  }

  if (
    !runServerAudit(
      "compatible_engine_trap",
      "Typing compatibility audit engine trapped",
      (audit) => audit.compatible(completedEvent.funbox),
    )
  ) {
    throw new ApiError(400, "Impossible funbox combination");
  }

  let keySpacingStats: KeyStats | undefined = undefined;
  if (
    completedEvent.keySpacing !== "toolong" &&
    completedEvent.keySpacing.length > 0
  ) {
    keySpacingStats = {
      average:
        completedEvent.keySpacing.reduce(
          (previous, current) => (current += previous),
        ) / completedEvent.keySpacing.length,
      sd: stdDev(completedEvent.keySpacing),
    };
  }

  let keyDurationStats: KeyStats | undefined = undefined;
  if (
    completedEvent.keyDuration !== "toolong" &&
    completedEvent.keyDuration.length > 0
  ) {
    keyDurationStats = {
      average:
        completedEvent.keyDuration.reduce(
          (previous, current) => (current += previous),
        ) / completedEvent.keyDuration.length,
      sd: stdDev(completedEvent.keyDuration),
    };
  }

  if (user.suspicious && completedEvent.testDuration <= 120) {
    await addImportantLog(
      "suspicious_user_result",
      resultAuditSummary(completedEvent),
      uid,
    );
  }

  if (
    completedEvent.mode === "time" &&
    (completedEvent.mode2 === "60" || completedEvent.mode2 === "15") &&
    completedEvent.wpm > 250 &&
    user.lbOptOut !== true
  ) {
    await addImportantLog(
      "highwpm_user_result",
      resultAuditSummary(completedEvent),
      uid,
    );
  }

  const resultFailure =
    getResultFailure(completedEvent) ?? getKeyDataFailure(completedEvent);
  if (resultFailure !== undefined) {
    await addImportantLog(
      "anticheat_rejected",
      {
        reason: resultFailure,
        submissionHash: resulthash,
        client: completedEvent.client,
        mode: completedEvent.mode,
        mode2: completedEvent.mode2,
        ...(resultFailure === "key-timeline-mismatch" &&
        completedEvent.keySpacing !== "toolong"
          ? {
              keyTimeline: {
                testDurationMs: completedEvent.testDuration * 1000,
                startToFirstKey: completedEvent.startToFirstKey,
                keySpacingTotal: completedEvent.keySpacing.reduce(
                  (sum, value) => sum + value,
                  0,
                ),
                lastKeyToEnd: completedEvent.lastKeyToEnd,
                keyCount: completedEvent.keySpacing.length + 1,
              },
            }
          : {}),
      },
      uid,
    );
    const status = ResultStatusCodes.RESULT_DATA_INVALID;
    return new ApiError(status.code, "Result data doesn't make sense");
  }

  const { eventLog } = input.body;
  let verification: ValidatedSubmission["verification"] =
    eventLog === undefined ? "absent" : "disabled";
  if (
    eventLog !== undefined &&
    context.configuration.anticheat.logVerification.enabled
  ) {
    // The submitted payload, before server normalization touches it.
    const verdict = verifyEventLog(input.body.result, eventLog);
    verification =
      verdict.kind === "verified"
        ? "verified"
        : verdict.kind === "unverifiable"
          ? (verdict.reason as ValidatedSubmission["verification"])
          : "invalid-log";
    console.info(
      JSON.stringify({
        event: "result_verification",
        verdict: verification,
        behaviorVersion: eventLog.behaviorVersion,
        client: completedEvent.client,
      }),
    );
    if (verdict.kind === "mismatch") {
      await addImportantLog(
        "anticheat_rejected",
        {
          reason: "event-log-mismatch",
          submissionHash: resulthash,
          client: completedEvent.client,
          mode: completedEvent.mode,
          mode2: completedEvent.mode2,
          mismatches: verdict.mismatches,
        },
        uid,
      );
      const status = ResultStatusCodes.RESULT_DATA_INVALID;
      return new ApiError(
        status.code,
        "Result data doesn't match its event log",
      );
    }
    if (verdict.kind === "unverifiable") {
      await addLog(
        "event_log_unverified",
        { reason: verdict.reason, submissionHash: resulthash },
        uid,
      );
    }
  }

  //dont use - result timestamp is unreliable, can be changed by system time and stuff
  // if (result.timestamp > Math.round(Date.now() / 1000) * 1000 + 10) {
  //   log(
  //     "time_traveler",
  //     {
  //       resultTimestamp: result.timestamp,
  //       serverTimestamp: Math.round(Date.now() / 1000) * 1000 + 10,
  //     },
  //     uid
  //   );
  //   return res.status(400).json({ message: "Time traveler detected" });

  const { data: lastResultTimestamp, error: lastResultError } =
    await lastResultTimestampRead;
  // An unavailable database must not be interpreted as an empty result history.
  if (
    lastResultError &&
    !(lastResultError instanceof ApiError && lastResultError.status === 404)
  ) {
    throw lastResultError;
  }

  // Abandoned-test time (incompleteTestSeconds/incompleteTests) is client
  // supplied. When a previous result exists it is bounded to real elapsed time
  // by the result-spacing check below. When it does not (new account, or all
  // results deleted) there is nothing to bound it against, so it must not be
  // credited toward timeTyping / XP / leaderboard eligibility.
  if (offline || !isSafeNumber(lastResultTimestamp)) {
    completedEvent.incompleteTestSeconds = 0;
    completedEvent.incompleteTests = [];
    if (offline) completedEvent.restartCount = 0;
  }

  //convert result test duration to miliseconds
  if (!offline) completedEvent.timestamp = Math.floor(Date.now() / 1000) * 1000;

  //check if now is earlier than last result plus duration (-1 second as a buffer)
  const testDurationMilis = completedEvent.testDuration * 1000;
  const incompleteTestsMilis = completedEvent.incompleteTestSeconds * 1000;
  // New-account first saves are bounded by a server timestamp too. Legacy
  // imports without a creation time retain the epoch fallback; client result
  // timestamps never establish the window.
  const previousTimestamp =
    lastResultTimestamp ?? (isSafeNumber(user.addedAt) ? user.addedAt : 0);
  const earliestPossible =
    previousTimestamp + testDurationMilis + incompleteTestsMilis;
  const nowNoMilis = Math.floor(Date.now() / 1000) * 1000;
  if (!offline && nowNoMilis < earliestPossible - 1000) {
    await addLog(
      "invalid_result_spacing",
      {
        lastTimestamp: lastResultTimestamp,
        accountCreatedAt: user.addedAt,
        earliestPossible,
        now: nowNoMilis,
        testDuration: testDurationMilis,
        difference: nowNoMilis - earliestPossible,
      },
      uid,
    );
    const status = ResultStatusCodes.RESULT_SPACING_INVALID;
    return new ApiError(status.code, "Invalid result spacing");
  }

  // The fixed-timing signature is independent of the selected test mode.
  if (
    completedEvent.wpm > context.configuration.anticheat.botCheckMinWpm &&
    completedEvent.testDuration <= TELEMETRY_CUTOFF_SECONDS &&
    (user.verified === false || user.verified === undefined) &&
    user.lbOptOut !== true
  ) {
    // Preserve the legacy time-mode telemetry requirement. Other modes can
    // legitimately complete through IME input with no physical key samples.
    if (
      completedEvent.mode === "time" &&
      (!keySpacingStats || !keyDurationStats)
    ) {
      await addImportantLog(
        "anticheat_rejected",
        {
          reason: "missing-key-data",
          submissionHash: resulthash,
        },
        uid,
      );
      const status = ResultStatusCodes.MISSING_KEY_DATA;
      return new ApiError(status.code, "Missing key data");
    }
    if (completedEvent.keyOverlap === undefined) {
      throw new ApiError(400, "Old key data format");
    }
    const botFailure = getBotFailure(completedEvent);
    if (botFailure !== undefined) {
      await addImportantLog(
        "anticheat_rejected",
        {
          reason: botFailure,
          submissionHash: resulthash,
        },
        uid,
      );
      //autoban
      const autoBanConfig = context.configuration.users.autoBan;
      if (autoBanConfig.enabled) {
        const didUserGetBanned = await UserDAL.recordAutoBanEvent(
          uid,
          autoBanConfig.maxCount,
          autoBanConfig.maxHours,
        );
        if (didUserGetBanned) {
          await Promise.all([
            purgeUserFromDailyLeaderboards(
              uid,
              context.configuration.dailyLeaderboards,
            ),
            WeeklyXpLeaderboard.purgeUserFromXpLeaderboards(
              uid,
              context.configuration.leaderboards.weeklyXp,
            ),
          ]);
          user.banned = true;
        }
      }
      const status = ResultStatusCodes.BOT_DETECTED;
      return new ApiError(status.code, "Possible bot detected");
    }
  }

  const replayCheck = context.configuration.anticheat.replayCheck;
  const timingHash = replayCheck.enabled
    ? getTimingFingerprint(completedEvent)
    : undefined;
  if (timingHash !== undefined) {
    const lastTimingHashes = user.lastTimingHashes ?? [];
    if (matchesTimingFingerprint(timingHash, lastTimingHashes)) {
      await addImportantLog(
        "anticheat_rejected",
        {
          reason: "replayed-key-timing",
          submissionHash: resulthash,
          mode: completedEvent.mode,
          mode2: completedEvent.mode2,
        },
        uid,
      );
      const status = ResultStatusCodes.DUPLICATE_RESULT;
      return new ApiError(status.code, "Duplicate result");
    }
    await UserDAL.updateLastTimingHashes(
      uid,
      [timingHash, ...lastTimingHashes].slice(0, replayCheck.maxFingerprints),
    );
  }

  if (keyDurationStats) {
    keyDurationStats.average = roundTo2(keyDurationStats.average);
    keyDurationStats.sd = roundTo2(keyDurationStats.sd);
  }
  if (keySpacingStats) {
    keySpacingStats.average = roundTo2(keySpacingStats.average);
    keySpacingStats.sd = roundTo2(keySpacingStats.sd);
  }

  return {
    context,
    input,
    uid,
    user,
    completedEvent,
    profile,
    offline,
    resulthash,
    submissionHash,
    lastResultTimestamp,
    keySpacingStats,
    keyDurationStats,
    verification,
  };
}
