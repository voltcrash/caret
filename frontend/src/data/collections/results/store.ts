import { operation } from "../../operations";
import { captureAccount } from "#app/account-scope.ts";
import { queryKeys } from "./keys";
import { normalizeResult } from "./normalize";
import { Client, Mode } from "@caret/schemas/shared";
import { queryCollectionOptions } from "@tanstack/query-db-collection";
import { BTreeIndex, createCollection } from "@tanstack/solid-db";
import { SnapshotResult } from "#shared/constants/default-snapshot.ts";
import { getQueryClient } from "../../queries";
import { isAuthenticated } from "#shared/states/core.ts";
import { getLastResult, setLastResult } from "#shared/states/snapshot.ts";
import { getTagsOnce, recoverTags } from "../tags";
import { applyIdWorkaround, recoverCollection } from "../utils/misc";
import { defineCollection } from "../utils/scope";

function seedLastResult(results: SnapshotResult<Mode>[]): void {
  const latest = results.reduce<SnapshotResult<Mode> | undefined>(
    (acc, result) =>
      acc === undefined || acc.timestamp < result.timestamp ? result : acc,
    undefined,
  );
  if (
    latest !== undefined &&
    (getLastResult()?.timestamp ?? -Infinity) < latest.timestamp
  ) {
    setLastResult(latest);
  }
}

function createResultsCollection(client: Client) {
  const collection = createCollection(
    queryCollectionOptions({
      staleTime: Infinity,
      // Synchronous typing/PB consumers require retained data.
      gcTime: Infinity,
      queryKey: queryKeys.root(client),
      enabled: isAuthenticated,
      queryFn: async () => {
        const lease = captureAccount();
        const [tagIds, response] = await Promise.all([
          getTagsOnce(),
          operation("results.get", { query: { client } }),
        ]);
        lease.assertCurrent();
        const knownTagIds = new Set([...tagIds.map((it) => it._id)]);

        if (!response.ok) {
          throw new Error(`Error fetching results:${response.message}`);
        }

        const results = response.data
          .map((result) => normalizeResult(result, knownTagIds))
          .map(applyIdWorkaround);

        seedLastResult(results);
        return results;
      },
      queryClient: getQueryClient(),
      getKey: (it) => it._id,
    }),
  );

  collection.createIndex((row) => row.timestamp, {
    indexType: BTreeIndex,
  });

  return collection;
}

export const resultsByClient = {
  web: defineCollection(import.meta.hot, () => createResultsCollection("web")),
};

export const resultsCollection = resultsByClient.web;

export function isResultsReady(): boolean {
  return resultsCollection().isReady();
}

/** Retries failed history, after the tags it loads first. */
export async function recoverResults(): Promise<void> {
  const collection = resultsCollection();
  if (collection.status !== "error") return;
  await recoverTags();
  await recoverCollection(collection);
}

export async function waitForResultsReady(): Promise<void> {
  const lease = captureAccount();
  const collection = resultsCollection();
  await recoverResults();
  // A switched account disposed this collection; waiting would restart it.
  lease.assertCurrent();
  await collection.stateWhenReady();
  lease.assertCurrent();
  // Hydrated queries can become ready without executing their query function.
  seedLastResult([...collection.values()]);
}

export function getResults(client: Client = "web"): SnapshotResult<Mode>[] {
  return [...resultsByClient[client]().values()];
}
