import type { QueryResult as PgQueryResult } from "pg";
import { queryTypes, type PreparedQuery, type QueryResult } from "./query";
import { statement } from "./client";
import { runtime } from "../runtime/env";
import {
  postgresError,
  isTransientDatabaseError,
  retryIdempotentWrite,
} from "./retry";
import { newId } from "../utils/id";

type BatchCommit =
  | { status: "acknowledged"; results: QueryResult[] }
  | { status: "recovered"; results?: undefined };

export type CommitBatchOptions = {
  /** Inspect each query result in order inside the transaction; throwing rolls it back. */
  onResult?: (index: number, result: QueryResult) => void;
};

/** Receipt and effects commit together; replay never applies an increment twice. */
export async function commitBatch(
  queries: PreparedQuery[],
  options?: CommitBatchOptions,
): Promise<BatchCommit> {
  const receipt = newId();
  const receiptQuery = statement(
    "INSERT INTO write_receipts(id,created_at) VALUES(?,?)",
    receipt,
    Date.now(),
  );
  return await retryIdempotentWrite(async () => {
    try {
      const sql = runtime().sql;
      const results = await sql.transaction(async (client) => {
        await client.query({
          text: receiptQuery.sql,
          values: receiptQuery.values,
          types: queryTypes,
        });
        const results: QueryResult[] = [];
        for (const [index, query] of queries.entries()) {
          const raw: PgQueryResult<Record<string, unknown>> =
            await client.query({
              text: query.sql,
              values: query.values,
              types: queryTypes,
            });
          const mapped: QueryResult = {
            results: raw.rows,
            rowCount: raw.rowCount ?? 0,
          };
          options?.onResult?.(index, mapped);
          results.push(mapped);
        }
        return results;
      });
      return {
        status: "acknowledged",
        results,
      };
    } catch (error) {
      const pg = postgresError(error);
      const duplicateReceipt =
        pg?.code === "23505" && pg.constraint === "write_receipts_pkey";
      if (!duplicateReceipt && !isTransientDatabaseError(error)) throw error;
      const committed = await retryIdempotentWrite(
        async () =>
          await statement(
            "SELECT id FROM write_receipts WHERE id=?",
            receipt,
          ).first(),
      );
      if (committed === null) throw error;
      return { status: "recovered" };
    }
  });
}
