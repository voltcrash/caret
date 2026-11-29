import { isUniqueViolation } from "../../../db/client";
import type { PreparedQuery } from "../../../db/query";
import { atomicUserWithReads } from "../../../db/mutation";
import type { RankingRow } from "../../../db/ranking";

import ApiError from "../../../utils/error";

import ResultStatusCodes from "../../../constants/result-status-codes";
import { getDailyLeaderboard } from "../../../dal/daily-leaderboards";

import * as WeeklyXpLeaderboard from "../../../dal/weekly-xp-leaderboard";

import { AddResultRequest, AddResultResponse } from "@caret/contracts/results";

import type { ServiceContext, OperationInput } from "../../context";

import { getCurrentDayTimestamp } from "@caret/util/date-and-time";
import { addLog } from "../../../dal/logs";
import { validateSubmission } from "./validation";
import { applyProgression, type PublicStatsUpdate } from "./progression";
import * as PublicDAL from "../../../dal/public";
import { getBySubmissionHash } from "../../../dal/result";
import { storedSubmissionHashes } from "./identity";
import { ApiResponse } from "../../../utils/api-response";
type RankRead = {
  query: PreparedQuery;
  /** Apply the batched read's row. */
  apply: (row: RankingRow | null) => void;
  /** Read and apply the rank separately. */
  read: () => Promise<void>;
};

/**
 * Committed daily/weekly ranks for a saved result. Each replaces the
 * placeholder rank progression set, or removes it when there is no entry.
 */
function rankReads(
  context: ServiceContext,
  input: OperationInput<undefined, AddResultRequest>,
  response: AddResultResponse,
): RankRead[] {
  const uid = context.actor.uid;
  const { language, mode, mode2, client } = input.body.result;
  const reads: RankRead[] = [];
  if (response.data.dailyLeaderboardRank !== undefined) {
    const config = context.configuration.dailyLeaderboards;
    const daily = getDailyLeaderboard(
      language,
      mode,
      mode2,
      config,
      -1,
      client,
    );
    const query = daily?.rankStatement(uid, config) ?? null;
    if (daily && query) {
      const set = (entry: { rank: number } | null): void => {
        if (entry) response.data.dailyLeaderboardRank = entry.rank;
        else delete response.data.dailyLeaderboardRank;
      };
      reads.push({
        query,
        apply: (row) => {
          set(daily.rankFrom(row));
        },
        read: async () => {
          set(await daily.getRank(uid, config));
        },
      });
    } else {
      delete response.data.dailyLeaderboardRank;
    }
  }
  if (response.data.weeklyXpLeaderboardRank !== undefined) {
    const config = context.configuration.leaderboards.weeklyXp;
    const weekly = WeeklyXpLeaderboard.get(config, undefined, client);
    const query = weekly?.rankStatement(uid, config) ?? null;
    if (weekly && query) {
      const set = (entry: { rank: number } | null): void => {
        if (entry) response.data.weeklyXpLeaderboardRank = entry.rank;
        else delete response.data.weeklyXpLeaderboardRank;
      };
      reads.push({
        query,
        apply: (row) => {
          set(weekly.rankFrom(row));
        },
        read: async () => {
          set(await weekly.getRank(uid, config));
        },
      });
    } else {
      delete response.data.weeklyXpLeaderboardRank;
    }
  }
  return reads;
}

type AtomicSubmissionOutcome = {
  response: AddResultResponse;
  publicStats?: PublicStatsUpdate;
  dailyTop10Audit?: Record<string, unknown>;
};

export async function addResult(
  context: ServiceContext,
  input: OperationInput<undefined, AddResultRequest>,
): Promise<AddResultResponse> {
  const uid = context.actor.uid;
  let ranks: RankRead[] = [];
  const { result: outcome, reads } = await atomicUserWithReads(
    uid,
    async () => await addResultAtomic(context, input),
    (result) => {
      ranks =
        result instanceof ApiError
          ? []
          : rankReads(context, input, result.response);
      // Ranks read in the committing batch see its writes: no extra trip.
      return ranks.map(({ query }) => query);
    },
  ).catch((error: unknown) => {
    if (isUniqueViolation(error)) {
      const status = ResultStatusCodes.DUPLICATE_RESULT;
      throw new ApiError(status.code, "Duplicate result");
    }
    throw error;
  });
  // Rejections before progression may commit their audit/strike writes. Throw
  // only after that batch succeeds; thrown errors inside atomicUser roll back.
  if (outcome instanceof ApiError) throw outcome;
  const { response, publicStats } = outcome;
  if (publicStats !== undefined) {
    // Best-effort post-commit increment (no write receipt) so the global counter
    // neither double-counts on retry nor adds cross-user row locks to user commits.
    context.background(
      PublicDAL.updateStats(
        publicStats.restartCount,
        publicStats.time,
        publicStats.client,
      ),
    );
  }
  if (reads !== undefined) {
    ranks.forEach(({ apply }, index) => {
      apply((reads[index]?.results[0] as RankingRow | undefined) ?? null);
    });
  } else {
    // Recovered acknowledgement: read the committed ranks together.
    await Promise.all(ranks.map(async ({ read }) => await read()));
  }
  const committedDailyRank = response.data.dailyLeaderboardRank;
  if (
    committedDailyRank !== undefined &&
    committedDailyRank >= 1 &&
    committedDailyRank <= 10 &&
    outcome.dailyTop10Audit !== undefined
  ) {
    const now = Date.now();
    const reset = getCurrentDayTimestamp();
    const limit = 6 * 60 * 60 * 1000;
    if (now - reset >= limit) {
      context.background(
        addLog("daily_leaderboard_top_10_result", outcome.dailyTop10Audit, uid),
      );
    }
  }
  return response;
}

async function addResultAtomic(
  context: ServiceContext,
  input: OperationInput<undefined, AddResultRequest>,
): Promise<AtomicSubmissionOutcome | ApiError> {
  const checkedHashes = input.body.acknowledgeDuplicate
    ? storedSubmissionHashes(input.body.result, context.actor.uid)
    : undefined;
  if (checkedHashes !== undefined) {
    // Server-computed hashes only: the client hash is not verified yet.
    const saved = await getBySubmissionHash(context.actor.uid, checkedHashes);
    if (saved !== undefined) {
      return {
        response: new ApiResponse("Result already saved", {
          verification: saved.verification,
          insertedId: saved._id,
          isPb: saved.isPb ?? false,
          tagPbs: [],
          xp: 0,
          dailyXpBonus: false,
          xpBreakdown: {},
          streak: 0,
          alreadySaved: true,
        }),
      };
    }
  }
  const validated = await validateSubmission(context, input, checkedHashes);
  if (validated instanceof ApiError) return validated;
  return await applyProgression(validated);
}
