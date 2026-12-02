import type { Collection } from "@tanstack/solid-db";

const tempIdPrefix = "temp_";

export function tempId(): string {
  return `${tempIdPrefix}${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

export function isTempId(id: string): boolean {
  return id.startsWith(tempIdPrefix);
}

/**
 * temp. workaround for  https://github.com/TanStack/db/issues/1524
 */
export function applyIdWorkaround<T extends { _id: string }>(item: T): T {
  Object.assign(item, { id: item._id });
  return item;
}

/**
 * Reloads a collection whose load failed, then the live queries that failed
 * with it: a source's reload leaves its failed live queries in `error`.
 */
export async function recoverCollection(
  collection: Pick<Collection, "status" | "reload" | "subscribers">,
): Promise<void> {
  if (collection.status !== "error") return;
  await collection.reload();
  await Promise.all(
    collection.subscribers.map(async ({ collection: query }) => {
      if (query?.status === "error") await query.reload();
    }),
  );
}
