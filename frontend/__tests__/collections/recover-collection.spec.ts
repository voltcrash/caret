import { queryCollectionOptions } from "@tanstack/query-db-collection";
import {
  createCollection,
  createLiveQueryCollection,
} from "@tanstack/solid-db";
import { QueryClient } from "@tanstack/solid-query";
import { expect, it } from "vite-plus/test";
import { recoverCollection } from "../../src/data/collections/utils/misc";

it("recovers live queries that failed with their source", async () => {
  let fail = true;
  const source = createCollection(
    queryCollectionOptions({
      queryKey: ["recover"],
      queryClient: new QueryClient({
        defaultOptions: { queries: { retry: false } },
      }),
      queryFn: async () => {
        if (fail) throw new Error("Server unavailable");
        return [{ id: "tag" }];
      },
      getKey: (row) => row.id,
    }),
  );
  const query = createLiveQueryCollection((q) => q.from({ row: source }));
  const subscription = query.subscribeChanges(() => undefined);
  await expect.poll(() => query.status).toBe("error");

  fail = false;
  await recoverCollection(source);
  expect(source.status).toBe("ready");
  expect(query.status).toBe("ready");
  expect(query.toArray.map((row) => row.id)).toEqual(["tag"]);
  subscription.unsubscribe();
});
