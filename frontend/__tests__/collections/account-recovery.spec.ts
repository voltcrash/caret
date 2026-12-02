import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { requireApplication } from "../../src/app/application";
import {
  waitForPresetsReady,
  getPresets,
} from "../../src/data/collections/presets";
import { refetchResults } from "../../src/data/collections/results";
import {
  getResults,
  isResultsReady,
  waitForResultsReady,
} from "../../src/data/collections/results/store";
import { waitForTagsReady, getTags } from "../../src/data/collections/tags";
import { setUserId } from "../../src/ts/states/core";
import {
  fail,
  mockOperation,
  ok,
  operationCalls,
  resetOperations,
} from "../__harness__/operations";

beforeEach(() => {
  resetOperations();
  setUserId("recover");
});
afterEach(() => {
  setUserId(null);
  requireApplication().queryClient.clear();
});

it("retries failed tags against the recovered account instead of replaying the old error", async () => {
  mockOperation("users.get", () => fail(500, "Server unavailable"));
  await expect(waitForTagsReady()).rejects.toThrow("Server unavailable");

  mockOperation("users.get", () =>
    ok({ tags: [{ _id: "tag", name: "practice" }] }),
  );
  await waitForTagsReady();
  expect(getTags().map((tag) => tag.name)).toEqual(["practice"]);
  expect(operationCalls).toHaveBeenCalledTimes(2);
});

it("retries failed presets and accepts an empty recovered collection", async () => {
  mockOperation("presets.get", () => fail(500, "Server unavailable"));
  await expect(waitForPresetsReady()).rejects.toThrow("Server unavailable");

  mockOperation("presets.get", () => ok([]));
  await waitForPresetsReady();
  expect(getPresets()).toEqual([]);
  expect(operationCalls).toHaveBeenCalledTimes(2);
});

it("retries failed history instead of waiting on the old error", async () => {
  mockOperation("users.get", () => ok({ tags: [] }));
  mockOperation("results.get", () => fail(500, "Server unavailable"));
  await expect(waitForResultsReady()).rejects.toThrow("Server unavailable");

  mockOperation("results.get", () => ok([]));
  await waitForResultsReady();
  expect(getResults()).toEqual([]);
});

it("recovers history whose tags lookup failed", async () => {
  mockOperation("users.get", () => fail(500, "Server unavailable"));
  mockOperation("results.get", () => ok([]));
  await expect(waitForResultsReady()).rejects.toThrow("Server unavailable");

  mockOperation("users.get", () => ok({ tags: [] }));
  await waitForResultsReady();
  expect(getResults()).toEqual([]);
});

it("refreshing failed history recovers it", async () => {
  mockOperation("users.get", () => ok({ tags: [] }));
  mockOperation("results.get", () => fail(500, "Server unavailable"));
  await expect(waitForResultsReady()).rejects.toThrow("Server unavailable");

  mockOperation("results.get", () => ok([]));
  await refetchResults();
  expect(isResultsReady()).toBe(true);
});
