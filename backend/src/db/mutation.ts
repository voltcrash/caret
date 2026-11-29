import { AsyncLocalStorage } from "node:async_hooks";
import { eq } from "drizzle-orm";
import type { PreparedQuery, QueryResult } from "./query";
import { users } from "./schema";
import { database, encode, statement } from "./client";
import ApiError from "../utils/error";
import { commitBatch } from "./commit";
import type { DBUser } from "../dal/user";

class VersionConflictError extends Error {}

type Draft = { uid: string; user: DBUser; statements: PreparedQuery[] };
const drafts = new AsyncLocalStorage<Draft>();

export function currentUserDraft(uid: string): DBUser | undefined {
  const draft = drafts.getStore();
  return draft?.uid === uid ? draft.user : undefined;
}

export async function readUser(uid: string): Promise<DBUser | undefined> {
  const draft = currentUserDraft(uid);
  if (draft) return structuredClone(draft);
  const row = (
    await database()
      .select({ data: users.data })
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1)
  )[0];
  return row?.data;
}

/** Enlist a write in the current user's atomic batch, or execute it directly. */
export async function stage(query: PreparedQuery): Promise<void> {
  const draft = drafts.getStore();
  if (draft) draft.statements.push(query);
  else await query.run();
}

function userStatement(user: DBUser, version: number): PreparedQuery {
  return statement(
    `UPDATE users SET name=?,name_key=?,email=?,xp=?,time_typing=?,completed_tests=?,started_tests=?,banned=?,lb_opt_out=?,needs_to_change_name=?,data=?,version=version+1 WHERE uid=? AND version=?`,
    user.name,
    user.name.toLowerCase(),
    user.email,
    user.xp ?? 0,
    user.timeTyping ?? 0,
    user.completedTests ?? 0,
    user.startedTests ?? 0,
    user.banned ?? false,
    user.lbOptOut ?? false,
    user.needsToChangeName ?? false,
    encode(user),
    user.uid,
    version,
  );
}

/** A PostgreSQL transaction is atomic. Updating the user row with its expected version rolls back every write when stale. */
export async function atomicUser<T>(
  uid: string,
  action: () => Promise<T>,
): Promise<T> {
  return (await atomicUserWithReads(uid, action, () => [])).result;
}

/**
 * `atomicUser`, plus reads appended to the committing batch: they observe its
 * writes without another round trip. `reads` is undefined when the commit's
 * acknowledgement was lost and recovered; callers then read separately.
 * Nested calls join the outer batch and return no reads.
 */
export async function atomicUserWithReads<T>(
  uid: string,
  action: () => Promise<T>,
  readsFor: (result: T) => PreparedQuery[],
): Promise<{ result: T; reads: QueryResult[] | undefined }> {
  if (currentUserDraft(uid)) {
    return { result: await action(), reads: undefined };
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    // Reload committed primary state after a version conflict.
    const row = (
      await database()
        .select({ data: users.data, version: users.version })
        .from(users)
        .where(eq(users.uid, uid))
        .limit(1)
    )[0];
    if (!row) throw new ApiError(404, "User not found");
    const user = row.data;
    const draft: Draft = {
      uid,
      user,
      statements: [],
    };
    const result = await drafts.run(draft, action);
    const reads = readsFor(result);
    try {
      const commit = await commitBatch(
        [userStatement(draft.user, row.version), ...draft.statements, ...reads],
        {
          onResult: (index, queryResult) => {
            if (index === 0 && queryResult.rowCount === 0) {
              throw new VersionConflictError();
            }
          },
        },
      );
      return {
        result,
        reads:
          commit.status === "recovered" || reads.length === 0
            ? undefined
            : commit.results.slice(-reads.length),
      };
    } catch (error) {
      if (!(error instanceof VersionConflictError)) {
        throw error;
      }
    }
  }
  throw new ApiError(409, "Concurrent update; please retry");
}

export async function mutateUser<T>(
  uid: string,
  transform: (user: DBUser) => T | Promise<T>,
): Promise<T> {
  return await atomicUser(uid, async () => {
    const user = currentUserDraft(uid);
    if (!user) throw new Error("Missing user draft");
    return await transform(user);
  });
}
