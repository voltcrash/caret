import * as ResultDAL from "../../../dal/result";
import { isDevEnvironment } from "../../../utils/misc";

import { ApiResponse } from "../../../utils/api-response";
import ApiError from "../../../utils/error";

import { getDailyLeaderboard } from "../../../utils/daily-leaderboards";
import * as UserDAL from "../../../dal/user";
import * as WeeklyXpLeaderboard from "../../../services/weekly-xp-leaderboard";
import { canFunboxGetPb } from "../../../utils/pb";
import { buildDbResult, resultAuditSummary } from "../../../utils/result";

import { addLog } from "../../../dal/logs";
import { AddResultResponse } from "@caret/contracts/results";
import { PostResultResponse } from "@caret/schemas/results";

import { getCurrentDayTimestamp } from "@caret/util/date-and-time";

import { getCachedConfiguration } from "../../../init/configuration";

import type { Client } from "@caret/schemas/shared";
import { qualifiesForRanked, type ValidatedSubmission } from "./context";
import { calculateXp, type XpResult } from "./xp";
import { reviewKeyTiming } from "./timing-review";

export type PublicStatsUpdate = {
  restartCount: number;
  time: number;
  client: Client | undefined;
};

export type ProgressionResult = {
  response: AddResultResponse;
  publicStats: PublicStatsUpdate;
};

export async function applyProgression(
  submission: ValidatedSubmission,
): Promise<ProgressionResult> {
  const {
    context,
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
  } = submission;
  let isPb = false;
  let tagPbs: string[] = [];
  const ranked = qualifiesForRanked(context, submission.verification);

  if (!offline && !completedEvent.bailedOut && ranked) {
    [isPb, tagPbs] = await Promise.all([
      UserDAL.checkIfPb(uid, user, completedEvent),
      UserDAL.checkIfTagPb(uid, user, completedEvent),
    ]);
  }

  if (
    !offline &&
    completedEvent.mode === "time" &&
    completedEvent.mode2 === "60"
  ) {
    await UserDAL.incrementBananas(
      uid,
      completedEvent.wpm,
      completedEvent.client,
    );
  }

  delete completedEvent.challenge;

  const afk = completedEvent.afkDuration ?? 0;
  const totalDurationTypedSeconds =
    completedEvent.testDuration + completedEvent.incompleteTestSeconds - afk;
  await UserDAL.updateTypingStats(
    uid,
    completedEvent.restartCount,
    totalDurationTypedSeconds,
    completedEvent.client,
  );

  const dailyLeaderboardsConfig = context.configuration.dailyLeaderboards;
  const dailyLeaderboard = getDailyLeaderboard(
    completedEvent.language,
    completedEvent.mode,
    completedEvent.mode2,
    dailyLeaderboardsConfig,
    -1,
    completedEvent.client,
  );

  let dailyLeaderboardRank = -1;

  const stopOnLetterTriggered =
    completedEvent.stopOnLetter && completedEvent.acc < 100;

  const minTimeTyping = (await getCachedConfiguration(true)).leaderboards
    .minTimeTyping;

  const userEligibleForLeaderboard =
    ranked &&
    user.banned !== true &&
    user.lbOptOut !== true &&
    (isDevEnvironment() || (profile.timeTyping ?? 0) > minTimeTyping);

  const validResultCriteria =
    !offline &&
    canFunboxGetPb(completedEvent) &&
    !completedEvent.bailedOut &&
    userEligibleForLeaderboard &&
    !stopOnLetterTriggered;

  const selectedBadgeId = user.inventory?.badges?.find((b) => b.selected)?.id;
  const isPremium =
    (await UserDAL.checkIfUserIsPremium(user.uid, user)) || undefined;

  if (dailyLeaderboard && validResultCriteria) {
    dailyLeaderboardRank = await dailyLeaderboard.addResult(
      {
        name: user.name,
        wpm: completedEvent.wpm,
        raw: completedEvent.rawWpm,
        acc: completedEvent.acc,
        consistency: completedEvent.consistency,
        timestamp: completedEvent.timestamp,
        uid,
        badgeId: selectedBadgeId,
        isPremium,
      },
      dailyLeaderboardsConfig,
    );
    if (
      dailyLeaderboardRank >= 1 &&
      dailyLeaderboardRank <= 10 &&
      completedEvent.testDuration <= 120
    ) {
      const now = Date.now();
      const reset = getCurrentDayTimestamp();
      const limit = 6 * 60 * 60 * 1000;
      if (now - reset >= limit) {
        await addLog(
          "daily_leaderboard_top_10_result",
          resultAuditSummary(completedEvent),
          uid,
        );
      }
    }
  }

  const streak = offline
    ? (profile.streak?.length ?? 0)
    : await UserDAL.updateStreak(
        uid,
        completedEvent.timestamp,
        completedEvent.client,
      );

  const xpGained: XpResult = offline
    ? { xp: 0 }
    : await calculateXp(
        completedEvent,
        context.configuration.users.xp,
        lastResultTimestamp,
        profile.xp ?? 0,
        streak,
      );

  if (isNaN(xpGained.xp)) {
    throw new ApiError(
      500,
      "Calculated XP is NaN",
      JSON.stringify({
        xpGained,
        result: resultAuditSummary(completedEvent),
      }),
      uid,
    );
  }

  if (xpGained.xp < 0) {
    throw new ApiError(
      500,
      "Calculated XP is negative",
      JSON.stringify({
        xpGained,
        result: resultAuditSummary(completedEvent),
      }),
      uid,
    );
  }

  const weeklyXpLeaderboardConfig = context.configuration.leaderboards.weeklyXp;
  let weeklyXpLeaderboardEntered = false;

  const weeklyXpLeaderboard = WeeklyXpLeaderboard.get(
    weeklyXpLeaderboardConfig,
    undefined,
    completedEvent.client,
  );
  if (
    !offline &&
    userEligibleForLeaderboard &&
    xpGained.xp > 0 &&
    weeklyXpLeaderboard
  ) {
    weeklyXpLeaderboardEntered = await weeklyXpLeaderboard.addResult(
      weeklyXpLeaderboardConfig,
      {
        entry: {
          uid,
          name: user.name,
          badgeId: selectedBadgeId,
          lastActivityTimestamp: Date.now(),
          isPremium,
          timeTypedSeconds: totalDurationTypedSeconds,
        },
        xpGained: xpGained.xp,
      },
    );
  }

  const dbresult = buildDbResult(completedEvent, user.name, isPb);
  dbresult.verification = submission.verification;
  dbresult.submissionHash = submissionHash;
  if (keySpacingStats !== undefined) {
    dbresult.keySpacingStats = keySpacingStats;
  }
  if (keyDurationStats !== undefined) {
    dbresult.keyDurationStats = keyDurationStats;
  }

  const addedResult = await ResultDAL.addResult(uid, dbresult);
  await reviewKeyTiming(
    completedEvent,
    {
      resultId: addedResult.insertedId,
      submissionHash: resulthash,
      verified: user.verified === true,
      lbOptOut: user.lbOptOut === true,
      suspicious: user.suspicious === true,
    },
    context.configuration.anticheat,
  );

  await UserDAL.incrementXp(uid, xpGained.xp, completedEvent.client);
  await UserDAL.incrementTestActivity(
    user,
    completedEvent.timestamp,
    completedEvent.client,
  );

  if (isPb) {
    await addLog(
      "user_new_pb",
      `${`${completedEvent.mode} ${completedEvent.mode2}`} ${
        completedEvent.wpm
      } ${completedEvent.acc}% ${completedEvent.rawWpm} ${
        completedEvent.consistency
      }% (${addedResult.insertedId})`,
      uid,
    );
  }

  const data: PostResultResponse = {
    verification: submission.verification,
    isPb,
    tagPbs,
    insertedId: addedResult.insertedId,
    xp: xpGained.xp,
    dailyXpBonus: xpGained.dailyBonus ?? false,
    xpBreakdown: xpGained.breakdown ?? {},
    streak,
  };

  if (dailyLeaderboardRank !== -1) {
    data.dailyLeaderboardRank = dailyLeaderboardRank;
  }

  if (weeklyXpLeaderboardEntered) {
    // Placeholder: the caller replaces it with the committed rank.
    data.weeklyXpLeaderboardRank = 0;
  }

  return {
    response: new ApiResponse("Result saved", data),
    publicStats: {
      restartCount: completedEvent.restartCount,
      time: totalDurationTypedSeconds,
      client: completedEvent.client,
    },
  };
}
