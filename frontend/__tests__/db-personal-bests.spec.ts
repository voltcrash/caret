import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const insertLocalResult = vi.hoisted(() => vi.fn());
const operationMock = vi.hoisted(() => vi.fn());
vi.mock("../src/data/collections/results", () => ({
  insertLocalResult,
}));
vi.mock("../src/data/operations", () => ({
  operation: operationMock,
}));

beforeEach(() => {
  insertLocalResult.mockClear();
  operationMock.mockReset();
});

import { requireApplication } from "../src/app/application";
import { getDefaultSnapshot } from "../src/ts/constants/default-snapshot";
import * as DB from "../src/ts/db";
import { ModifiableTestActivityCalendar } from "../src/ts/elements/test-activity-calendar";
import { getSnapshot as observedSnapshot } from "../src/ts/states/snapshot";

function result(
  wpm: number,
  overrides: Record<string, unknown> = {},
): NonNullable<DB.SaveLocalResultData["result"]> {
  return {
    mode: "time",
    mode2: "15",
    punctuation: false,
    numbers: false,
    language: "english",
    difficulty: "normal",
    lazyMode: false,
    wpm,
    acc: 95,
    rawWpm: wpm + 5,
    consistency: 80,
    testDuration: 15,
    incompleteTestSeconds: 0,
    afkDuration: 0,
    restartCount: 0,
    timestamp: 0,
    ...overrides,
  } as NonNullable<DB.SaveLocalResultData["result"]>;
}

const pb = (lazyMode = false): ReturnType<typeof DB.getLocalPB> =>
  DB.getLocalPB("time", "15", false, false, "english", "normal", lazyMode, []);

describe("local personal bests", () => {
  it("publishes favorite acknowledgements through the account query without losing progression", () => {
    DB.setSnapshot({ ...getDefaultSnapshot(), xp: 42 });
    DB.updateLocalQuoteFavorite("english", "7", true);
    expect(observedSnapshot()?.favoriteQuotes?.english).toEqual(["7"]);
    DB.updateLocalQuoteFavorite("english", "7", true);
    DB.updateLocalQuoteFavorite("english", "8", true);
    DB.updateLocalQuoteFavorite("english", "7", false);
    expect(observedSnapshot()?.favoriteQuotes?.english).toEqual(["8"]);
    expect(DB.getSnapshot()?.xp).toBe(42);
  });
  it("creates, updates and separates personal bests by settings", async () => {
    const snapshot = getDefaultSnapshot();
    snapshot.personalBests = { words: {} } as typeof snapshot.personalBests;
    DB.setSnapshot(snapshot);

    DB.saveLocalResult({ isPb: true, result: result(70) });
    expect(pb()).toMatchObject({ wpm: 70, raw: 75 });

    DB.saveLocalResult({ isPb: true, result: result(90) });
    DB.saveLocalResult({ isPb: true, result: result(60, { lazyMode: true }) });
    expect(pb()).toMatchObject({ wpm: 90 });
    expect(pb(true)).toMatchObject({ wpm: 60, lazyMode: true });
    expect(DB.getSnapshot()?.personalBests?.time["15"]).toHaveLength(2);

    DB.saveLocalResult({ isPb: false, result: result(120) });
    expect(pb()).toMatchObject({ wpm: 90 });
    // saveLocalResult imports the collection asynchronously. Keep the frame and
    // its mock alive until every local save has reached that collection.
    await vi.waitFor(() => expect(insertLocalResult).toHaveBeenCalledTimes(4));
  });

  it("clones snapshot subtrees immutably across saveLocalResult and addXp", async () => {
    const today = new Date();
    const calendar = new ModifiableTestActivityCalendar([1], today, 1);
    DB.setSnapshot({
      ...getDefaultSnapshot(),
      xp: 10,
      testActivity: calendar,
    });
    const before = DB.getSnapshot();
    if (before === undefined) throw new Error("missing snapshot");
    const beforeStats = before.typingStats;
    const beforePbs = before.personalBests;

    DB.saveLocalResult({
      isPb: true,
      xp: 25,
      streak: 3,
      result: result(85, { timestamp: today.getTime() }),
    });
    const afterSave = DB.getSnapshot();
    if (afterSave === undefined) throw new Error("missing updated snapshot");
    expect(before.xp).toBe(10);
    expect(beforeStats.completedTests).toBe(0);
    expect(beforePbs.time["15"]).toBeUndefined();
    expect(calendar.getTotalTests()).toBe(1);
    expect(afterSave.xp).toBe(35);
    expect(afterSave.typingStats.completedTests).toBe(1);
    expect(afterSave.personalBests.time["15"]).toHaveLength(1);
    expect(afterSave.testActivity?.getTotalTests()).toBe(2);

    DB.addXp(5);
    expect(afterSave.xp).toBe(35);
    expect(DB.getSnapshot()?.xp).toBe(40);
    await vi.waitFor(() => expect(insertLocalResult).toHaveBeenCalledTimes(1));
  });

  it("updates lbMemory only when the RPC succeeds for the same account lease", async () => {
    const app = requireApplication();
    app.accountData.setActor("user-a");
    DB.setSnapshot({
      ...getDefaultSnapshot(),
      lbMemory: { time: { "15": { english: 10 }, "60": { english: 0 } } },
    });
    const initial = DB.getSnapshot();
    if (initial === undefined) throw new Error("missing snapshot");

    operationMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      message: "failed",
    });
    await DB.updateLbMemory("time", "15", "english", 3, true);
    expect(DB.getSnapshot()?.lbMemory?.time?.["15"]?.english).toBe(10);

    operationMock.mockImplementationOnce(async () => {
      app.accountData.setActor("user-b");
      return { ok: true, status: 200, message: "ok", data: null };
    });
    await DB.updateLbMemory("time", "15", "english", 2, true);
    expect(DB.getSnapshot()).toBeUndefined();

    app.accountData.setActor("user-a");
    DB.setSnapshot(initial);
    operationMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      message: "ok",
      data: null,
    });
    await DB.updateLbMemory("time", "15", "english", 1, true);
    expect(initial.lbMemory?.time?.["15"]?.english).toBe(10);
    expect(DB.getSnapshot()?.lbMemory?.time?.["15"]?.english).toBe(1);
    app.accountData.setActor(null);
  });
});
