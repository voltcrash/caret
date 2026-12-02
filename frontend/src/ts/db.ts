import { captureAccount } from "../app/account-scope";
import { operation } from "../data/operations";
import { showErrorNotification } from "./states/notifications";
import { isAuthenticated } from "./states/core";
import * as Dates from "date-fns";
import {
  ModifiableTestActivityCalendar,
  TestActivityCalendar,
} from "./elements/test-activity-calendar";
import { beginLoaderBar } from "./states/loader-bar";
import type { GetTestActivityResponse } from "@caret/contracts/users";
import { Difficulty } from "@caret/schemas/configs";
import {
  Mode,
  Mode2,
  PersonalBest,
  PersonalBests,
} from "@caret/schemas/shared";
import { Snapshot, SavedResult } from "./constants/default-snapshot";
import { getFirstDayOfTheWeek } from "./utils/date-and-time";
import { Language } from "@caret/schemas/languages";
import { sync as syncServerConfiguration } from "./states/server-configuration";
import { setLastResult } from "./states/snapshot";
import { XpBreakdown } from "@caret/schemas/results";
import { setXpBarData } from "./states/header";
import { FunboxMetadata } from "@caret/funbox";
import { getQueryClient } from "../data/queries";
import {
  type AccountData,
  getAccountActivityQueryOptions,
  getAccountQueryOptions,
  loadAccountData,
} from "../data/queries/account";
import { SnapshotInitError } from "./utils/snapshot-init-error";
import { updateTagsInFilterStorage } from "./states/result-filters";
import { emptyPersonalBests } from "./utils/personal-bests";

function accountKey(): readonly unknown[] {
  return getAccountQueryOptions().queryKey;
}

/** The actor's web account (query-owned), or undefined before it loads. */
function getAccount(): AccountData | undefined {
  return getQueryClient().getQueryData<AccountData>(accountKey());
}

export function getSnapshot(): Snapshot | undefined {
  return getAccount();
}

/** Apply an accepted favorite mutation to the current canonical account. */
export function updateLocalQuoteFavorite(
  language: Language,
  quoteId: string,
  favorite: boolean,
): void {
  const snapshot = getSnapshot();
  if (snapshot === undefined) return;
  const ids = snapshot.favoriteQuotes?.[language] ?? [];
  setSnapshot({
    ...snapshot,
    favoriteQuotes: {
      ...snapshot.favoriteQuotes,
      [language]: favorite
        ? [...new Set([...ids, quoteId])]
        : ids.filter((id) => id !== quoteId),
    },
  });
}

/**
 * Explicit cache write for a local acknowledgement or profile edit. Server
 * moderation fields (banned, verified, leaderboard opt-out) keep their
 * loaded values.
 */
export function setSnapshot(newSnapshot: Snapshot | undefined): void {
  const client = getQueryClient();
  if (newSnapshot === undefined) {
    // Resetting (not removing) also clears the reactive view's observer.
    void client.resetQueries({ queryKey: accountKey(), exact: true });
  } else {
    const previous = getAccount();
    client.setQueryData<AccountData>(accountKey(), {
      ...previous,
      ...newSnapshot,
      banned: previous?.banned,
      verified: previous?.verified,
      lbOptOut: previous?.lbOptOut,
    });
  }
}

/** Load the account (and server configuration) for the current actor. */
export async function initSnapshot(): Promise<Snapshot | false> {
  if (!isAuthenticated()) return false;
  const [account] = await Promise.all([
    loadAccountData(),
    syncServerConfiguration(),
  ]);
  if (account === undefined) {
    throw new SnapshotInitError(
      `Request was successful but user data is null/undefined`,
      200,
    );
  }
  updateTagsInFilterStorage(account.tags?.map((it) => it._id) ?? []);
  return account;
}
export function getLocalPB<M extends Mode>(
  mode: M,
  mode2: Mode2<M>,
  punctuation: boolean,
  numbers: boolean,
  language: string,
  difficulty: Difficulty,
  lazyMode: boolean,
  funboxes: FunboxMetadata[],
): PersonalBest | undefined {
  if (!funboxes.every((f) => f.canGetPb)) {
    return undefined;
  }

  const pbs = getSnapshot()?.personalBests?.[mode]?.[mode2] as
    | PersonalBest[]
    | undefined;

  return pbs?.find(
    (pb) =>
      (pb.punctuation ?? false) === punctuation &&
      (pb.numbers ?? false) === numbers &&
      pb.difficulty === difficulty &&
      pb.language === language &&
      (pb.lazyMode ?? false) === lazyMode,
  );
}

function withLocalPB<M extends Mode>(
  personalBests: PersonalBests | undefined,
  mode: M,
  mode2: Mode2<M>,
  punctuation: boolean,
  numbers: boolean,
  language: Language,
  difficulty: Difficulty,
  lazyMode: boolean,
  wpm: number,
  acc: number,
  raw: number,
  consistency: number,
): PersonalBests | undefined {
  if (mode === "quote") return personalBests;
  const base: PersonalBests = {
    ...emptyPersonalBests(),
    ...personalBests,
  };
  const byMode2 = {
    ...(base[mode] as
      | Partial<Record<string | number, PersonalBest[]>>
      | undefined),
  };
  const existing = byMode2[mode2] ?? [];
  const matches = (pb: PersonalBest): boolean =>
    (pb.punctuation ?? false) === punctuation &&
    (pb.numbers ?? false) === numbers &&
    pb.difficulty === difficulty &&
    pb.language === language &&
    (pb.lazyMode ?? false) === lazyMode;
  const now = Date.now();
  let matched = false;
  const nextList = existing.map((pb) => {
    if (!matches(pb)) return pb;
    matched = true;
    return {
      ...pb,
      wpm,
      acc,
      raw,
      timestamp: now,
      consistency,
      lazyMode,
    };
  });
  if (!matched) {
    nextList.push({
      language,
      difficulty,
      lazyMode,
      punctuation,
      numbers,
      wpm,
      acc,
      raw,
      timestamp: now,
      consistency,
    });
  }
  byMode2[mode2] = nextList;
  return {
    ...base,
    [mode]: byMode2,
  };
}

export async function updateLbMemory<M extends Mode>(
  mode: M,
  mode2: Mode2<M> | undefined,
  language: Language,
  rank: number,
  api = false,
): Promise<void> {
  if (mode2 === undefined) return;
  if (mode === "time") {
    const lease = captureAccount();
    const timeMode = mode;
    const timeMode2 = mode2 as "15" | "60";

    const snapshot = getSnapshot();
    if (!snapshot) return;
    const current = snapshot.lbMemory?.[timeMode]?.[timeMode2]?.[language];

    if (api && current !== rank) {
      const response = await operation("users.updateLeaderboardMemory", {
        body: { mode, mode2, language, rank },
      });
      if (!lease.isCurrent() || !response.ok) return;
    }
    const latest = getSnapshot();
    if (!latest) return;
    const prevLbMemory = latest.lbMemory ?? {
      time: { "15": { english: 0 }, "60": { english: 0 } },
    };
    const prevTime = prevLbMemory[timeMode] ?? {
      "15": { english: 0 },
      "60": { english: 0 },
    };
    const prevMode2 = prevTime[timeMode2] ?? {};
    setSnapshot({
      ...latest,
      lbMemory: {
        ...prevLbMemory,
        [timeMode]: {
          ...prevTime,
          [timeMode2]: {
            ...prevMode2,
            [language]: rank,
          },
        },
      },
    });
  }
}

export type SaveLocalResultData = {
  xp?: number;
  xpBreakdown?: XpBreakdown;
  streak?: number;
  result?: SavedResult;
  isPb?: boolean;
};

export function saveLocalResult(data: SaveLocalResultData): void {
  const lease = captureAccount();
  const snapshot = getSnapshot();
  if (!snapshot) return;

  let next: Snapshot = { ...snapshot };

  if (data.result !== undefined) {
    const result = data.result;
    void import("../data/collections/results").then(async (m) =>
      lease.isCurrent() ? m.insertLocalResult({ result }) : undefined,
    );
    setLastResult(data.result);
    if (snapshot.testActivity !== undefined) {
      const nextActivity = ModifiableTestActivityCalendar.fromStored(
        snapshot.testActivity.toStored(),
      );
      nextActivity.increment(new Date(data.result.timestamp));
      next = { ...next, testActivity: nextActivity };
    }
    const prevStats = snapshot.typingStats ?? {
      timeTyping: 0,
      startedTests: 0,
      completedTests: 0,
    };

    const time =
      data.result.testDuration +
      data.result.incompleteTestSeconds -
      data.result.afkDuration;

    next = {
      ...next,
      typingStats: {
        timeTyping: prevStats.timeTyping + time,
        startedTests: prevStats.startedTests + data.result.restartCount + 1,
        completedTests: prevStats.completedTests + 1,
      },
    };

    if (data.isPb) {
      const nextPbs = withLocalPB(
        next.personalBests,
        data.result.mode,
        data.result.mode2,
        data.result.punctuation,
        data.result.numbers,
        data.result.language,
        data.result.difficulty,
        data.result.lazyMode,
        data.result.wpm,
        data.result.acc,
        data.result.rawWpm,
        data.result.consistency,
      );
      if (nextPbs !== undefined) {
        next = { ...next, personalBests: nextPbs };
      }
    }
  }

  if (data.xp !== undefined) {
    next = { ...next, xp: (next.xp ?? 0) + data.xp };
  }

  if (data.streak !== undefined) {
    next = {
      ...next,
      streak: data.streak,
      maxStreak: Math.max(next.maxStreak, data.streak),
    };
  }

  setSnapshot(next);
  if (data.xp !== undefined) {
    setXpBarData({
      addedXp: data.xp,
      resultingXp: next.xp,
      breakdown: data.xpBreakdown,
    });
  }
}

export function addXp(xp: number, breakdown?: XpBreakdown): void {
  const snapshot = getSnapshot();
  if (!snapshot) return;

  const nextXp = (snapshot.xp ?? 0) + xp;
  setSnapshot({ ...snapshot, xp: nextXp });
  setXpBarData({
    addedXp: xp,
    resultingXp: nextXp,
    breakdown: breakdown,
  });
}

type ActivityArchive = NonNullable<GetTestActivityResponse["data"]>;
const archives = new WeakMap<
  ActivityArchive,
  Record<string, TestActivityCalendar>
>();

/** Derived once per loaded archive; the activity query owns the data. */
function archiveCalendars(
  data: ActivityArchive,
): Record<string, TestActivityCalendar> {
  let calendars = archives.get(data);
  if (calendars === undefined) {
    calendars = {};
    const firstDayOfTheWeek = getFirstDayOfTheWeek();
    const currentYear = new Date().getFullYear().toString();
    for (const year in data) {
      if (year === currentYear) continue;
      const testsByDays = data[year] ?? [];
      const lastDay = Dates.addDays(
        new Date(parseInt(year), 0, 1),
        testsByDays.length,
      );
      calendars[year] = new TestActivityCalendar(
        testsByDays,
        lastDay,
        firstDayOfTheWeek,
        true,
      );
    }
    archives.set(data, calendars);
  }
  return calendars;
}

export async function getTestActivityCalendar(
  yearString: string,
): Promise<TestActivityCalendar | undefined> {
  const lease = captureAccount();
  const dbSnapshot = getSnapshot();
  if (!isAuthenticated() || dbSnapshot === undefined) return undefined;

  if (yearString === "current") return dbSnapshot.testActivity;

  const currentYear = new Date().getFullYear().toString();
  if (yearString === currentYear) {
    return dbSnapshot.testActivity?.getFullYearCalendar();
  }

  const options = {
    ...getAccountActivityQueryOptions("web"),
    staleTime: Infinity,
  };
  let data = getQueryClient().getQueryData(options.queryKey);
  if (data === undefined) {
    const releaseLoader = beginLoaderBar();
    try {
      data = await getQueryClient().query(options);
    } catch (error) {
      lease.assertCurrent();
      showErrorNotification("Error getting test activities", { error });
      return undefined;
    } finally {
      releaseLoader();
    }
    lease.assertCurrent();
  }
  return data === null ? undefined : archiveCalendars(data)[yearString];
}
