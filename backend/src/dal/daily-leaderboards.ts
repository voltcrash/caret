import { matchesAPattern, kogascore, omit } from "../utils/misc";
import type {
  Configuration,
  ValidModeRule,
} from "@caret/schemas/configuration";
import type {
  LeaderboardEntry,
  DailyLeaderboardEntry,
} from "@caret/schemas/leaderboards";
import type { Client, Mode, Mode2 } from "@caret/schemas/shared";
import { getCurrentDayTimestamp } from "@caret/util/date-and-time";
import { statement, encode } from "../db/client";
import { stage } from "../db/mutation";
import type { PreparedQuery } from "../db/query";
import {
  rankingPage,
  rankingUserStatement,
  type RankingRow,
} from "../db/ranking";
function unpack(row: RankingRow): LeaderboardEntry {
  return {
    ...(JSON.parse(row.data) as DailyLeaderboardEntry),
    rank: row.rank,
  };
}
export class DailyLeaderboard {
  private readonly modeRule: ValidModeRule;
  private readonly customTime: number;
  private readonly client: Client;
  private readonly board: string;
  constructor(
    modeRule: ValidModeRule,
    customTime = -1,
    client: Client = "web",
  ) {
    this.modeRule = modeRule;
    this.customTime = customTime;
    this.client = client;
    this.board = `${modeRule.language}:${modeRule.mode}:${modeRule.mode2}`;
  }
  private period(): number {
    return this.customTime === -1 ? getCurrentDayTimestamp() : this.customTime;
  }
  /**
   * Stage this entry if it improves the user's score and fits inside top `maxResults`.
   * Resolves true when staged; callers read the committed rank via `rankStatement`/`getRank`.
   */
  public async addResult(
    entry: DailyLeaderboardEntry,
    config: Configuration["dailyLeaderboards"],
  ): Promise<boolean> {
    if (!config.enabled || config.maxResults <= 0) return false;
    const period = this.period();
    const score = kogascore(entry.wpm, entry.acc, entry.timestamp);
    // Check existing personal score and the maxResults-th cutoff in one round trip,
    // without a full count(*) scan across entries ahead of this score.
    const check = await statement(
      `SELECT
        (SELECT score FROM daily_entries WHERE board=? AND period=? AND uid=?) AS previous,
        cutoff.score AS cutoff_score,
        cutoff.uid AS cutoff_uid
       FROM (SELECT 1) AS _
       LEFT JOIN LATERAL (
         SELECT score, uid FROM daily_entries
         WHERE board=? AND period=? AND uid<>?
         ORDER BY score DESC, uid DESC
         OFFSET ? LIMIT 1
       ) AS cutoff ON true`,
      this.board,
      period,
      entry.uid,
      this.board,
      period,
      entry.uid,
      config.maxResults - 1,
    ).first<{
      previous: number | null;
      cutoff_score: number | null;
      cutoff_uid: string | null;
    }>();
    if (
      check?.previous !== null &&
      check?.previous !== undefined &&
      check.previous >= score
    ) {
      return false;
    }
    if (
      check?.cutoff_score !== null &&
      check?.cutoff_score !== undefined &&
      (score < check.cutoff_score ||
        (score === check.cutoff_score && entry.uid <= (check.cutoff_uid ?? "")))
    ) {
      return false;
    }
    await stage(
      statement(
        "INSERT INTO daily_entries(board,period,uid,score,expires_at,data) VALUES(?,?,?,?,?,?) ON CONFLICT(board,period,uid) DO UPDATE SET score=excluded.score,data=excluded.data WHERE excluded.score>daily_entries.score",
        this.board,
        period,
        entry.uid,
        score,
        period + config.leaderboardExpirationTimeInDays * 86400000,
        encode(entry),
      ),
    );
    await stage(
      statement(
        "DELETE FROM daily_entries WHERE board=? AND period=? AND uid NOT IN (SELECT uid FROM daily_entries WHERE board=? AND period=? ORDER BY score DESC,uid DESC LIMIT ?)",
        this.board,
        period,
        this.board,
        period,
        config.maxResults,
      ),
    );
    return true;
  }
  public async getResults(
    page: number,
    pageSize: number,
    config: Configuration["dailyLeaderboards"],
    premium: boolean,
    includeExpired = false,
  ): Promise<{
    entries: LeaderboardEntry[];
    count: number;
    minWpm: number;
  } | null> {
    if (!config.enabled) return null;
    const result = await rankingPage(
      "daily_entries",
      this.period(),
      page,
      pageSize,
      this.board,
      includeExpired,
    );
    return {
      entries: result.rows
        .map(unpack)
        .map((entry) => (premium ? entry : omit(entry, ["isPremium"]))),
      count: result.count,
      minWpm: result.minWpm,
    };
  }
  public async getRank(
    uid: string,
    config: Configuration["dailyLeaderboards"],
  ): Promise<LeaderboardEntry | null> {
    const query = this.rankStatement(uid, config);
    return query === null
      ? null
      : this.rankFrom(await query.first<RankingRow>());
  }
  /** `getRank` as a statement, so it can join another batch. */
  public rankStatement(
    uid: string,
    config: Configuration["dailyLeaderboards"],
  ): PreparedQuery | null {
    if (!config.enabled) return null;
    return rankingUserStatement(
      "daily_entries",
      this.period(),
      uid,
      this.board,
    );
  }
  public rankFrom(row: RankingRow | null | undefined): LeaderboardEntry | null {
    return row ? unpack(row) : null;
  }
}
export async function purgeUserFromDailyLeaderboards(
  uid: string,
  _config: Configuration["dailyLeaderboards"],
  _client?: Client,
): Promise<void> {
  await stage(statement("DELETE FROM daily_entries WHERE uid=?", uid));
}
function isValidModeRule(
  modeRule: ValidModeRule,
  modeRules: ValidModeRule[],
): boolean {
  const { language, mode, mode2 } = modeRule;

  return modeRules.some((rule) => {
    const matchesLanguage = matchesAPattern(language, rule.language);
    const matchesMode = matchesAPattern(mode, rule.mode);
    const matchesMode2 = matchesAPattern(mode2, rule.mode2);
    return matchesLanguage && matchesMode && matchesMode2;
  });
}

export function getDailyLeaderboard(
  language: string,
  mode: Mode,
  mode2: Mode2<Mode>,
  dailyLeaderboardsConfig: Configuration["dailyLeaderboards"],
  customTimestamp = -1,
  client: Client = "web",
): DailyLeaderboard | null {
  const { validModeRules, enabled } = dailyLeaderboardsConfig;

  const modeRule: ValidModeRule = { language, mode, mode2 };
  const isValidMode = isValidModeRule(modeRule, validModeRules);

  if (!enabled || !isValidMode) {
    return null;
  }

  return new DailyLeaderboard(modeRule, customTimestamp, client);
}
