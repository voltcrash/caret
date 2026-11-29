import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { createTestRuntime, seedUser } from "./helpers";
import { runtime, withRuntime } from "../../src/runtime/env";
import { statement } from "../../src/db/client";
import { commitBatch } from "../../src/db/commit";
import { atomicUser, mutateUser, stage } from "../../src/db/mutation";
import { MAINTENANCE_CRON, scheduled } from "../../src/runtime/tasks";

describe("receipt-protected PostgreSQL commits", () => {
  let test: Awaited<ReturnType<typeof createTestRuntime>>;
  beforeAll(async () => {
    test = await createTestRuntime();
  });
  afterAll(async () => await test?.dispose());

  it.each(
    ["before", "after"].flatMap((failure) =>
      ["ECONNRESET", "EPIPE", "ETIMEDOUT"].map((code) => ({ failure, code })),
    ),
  )(
    "does not double-apply progression on $code $failure commit",
    async ({ failure, code }) => {
      const uid = `retry-${failure}-${code}`;
      await seedUser(test.env, uid);
      await withRuntime(test.env, async () => {
        const scope = runtime();
        const sql = scope.sql;
        const original = sql.transaction.bind(sql);
        let batches = 0;
        const mock = vi
          .spyOn(sql, "transaction")
          .mockImplementation(async (...args) => {
            batches++;
            if (batches === 1 && failure === "before") {
              throw Object.assign(new Error(`read ${code}`), { code });
            }
            const result = await original(...args);
            if (batches === 1 && failure === "after") {
              throw Object.assign(new Error(`read ${code}`), { code });
            }
            return result;
          });
        let callbacks = 0;
        const result = await atomicUser(uid, async () => {
          callbacks++;
          await mutateUser(uid, (user) => {
            user.xp = (user.xp ?? 0) + 25;
          });
          await stage(
            statement(
              "INSERT INTO public_stats(id,tests_completed) VALUES(?,1)",
              uid,
            ),
          );
          return "saved";
        });
        mock.mockRestore();
        expect(result).toBe("saved");
        mock.mockRestore();
        expect(callbacks).toBe(1);
        expect(batches).toBe(failure === "before" ? 2 : 1);
        expect(
          await statement(
            "SELECT xp,version FROM users WHERE uid=?",
            uid,
          ).first(),
        ).toEqual({ xp: 25, version: 1 });
        expect(
          await statement(
            "SELECT tests_completed FROM public_stats WHERE id=?",
            uid,
          ).first("tests_completed"),
        ).toBe(1);
        expect(
          await statement("SELECT count(*) AS n FROM mutation_guards").first(
            "n",
          ),
        ).toBe(0);
      });
    },
  );

  it("rolls back receipts together with failed effects", async () => {
    await withRuntime(test.env, async () => {
      const before = await statement(
        "SELECT count(*) AS n FROM write_receipts",
      ).first("n");
      await expect(
        commitBatch([
          statement("INSERT INTO public_stats(id) VALUES('rolled-back-retry')"),
          statement(
            "INSERT INTO mutation_guards(id,valid) VALUES('invalid-retry',0)",
          ),
        ]),
      ).rejects.toThrow("mutation_version");
      expect(
        await statement("SELECT count(*) AS n FROM write_receipts").first("n"),
      ).toBe(before);
      expect(
        await statement(
          "SELECT id FROM public_stats WHERE id='rolled-back-retry'",
        ).first(),
      ).toBeNull();
    });
  });

  it("handles an original commit arriving after an initially empty recovery probe", async () => {
    await seedUser(test.env, "delayed-commit");
    await withRuntime(test.env, async () => {
      const sql = runtime().sql;
      const original = sql.transaction.bind(sql);
      let pending: Parameters<typeof original> | undefined;
      let batches = 0;
      const mock = vi
        .spyOn(sql, "transaction")
        .mockImplementation(async (...args) => {
          batches++;
          if (batches === 1) {
            pending = args;
            throw new Error("Network connection lost");
          }
          if (pending !== undefined) {
            await original(...pending);
            pending = undefined;
          }
          return await original(...args);
        });
      let callbacks = 0;
      await atomicUser("delayed-commit", async () => {
        callbacks++;
        await mutateUser("delayed-commit", (user) => {
          user.xp = (user.xp ?? 0) + 25;
        });
      });
      expect(callbacks).toBe(1);
      mock.mockRestore();
      expect(batches).toBe(2);
      expect(
        await statement(
          "SELECT xp,version FROM users WHERE uid='delayed-commit'",
        ).first(),
      ).toEqual({ xp: 25, version: 1 });
    });
  });

  it("stops after four failed batch attempts without repeating callbacks or effects", async () => {
    await seedUser(test.env, "retry-exhausted");
    await withRuntime(test.env, async () => {
      let batches = 0;
      const mock = vi
        .spyOn(runtime().sql, "transaction")
        .mockImplementation(async () => {
          batches++;
          throw new Error("Network connection lost");
        });
      let callbacks = 0;
      await expect(
        atomicUser("retry-exhausted", async () => {
          callbacks++;
          await mutateUser("retry-exhausted", (user) => {
            user.xp = 25;
          });
        }),
      ).rejects.toThrow("Network connection lost");
      expect(callbacks).toBe(1);
      mock.mockRestore();
      expect(batches).toBe(4);
      expect(
        await statement(
          "SELECT xp,version FROM users WHERE uid='retry-exhausted'",
        ).first(),
      ).toEqual({ xp: 0, version: 0 });
    });
  });

  it("purges expired receipts while retaining recent commits", async () => {
    await test.db
      .prepare(
        "INSERT INTO audit_logs(id,uid,event,timestamp,important,data) VALUES('old-important','','test',0,true,'{}')",
      )
      .run();
    await test.db
      .prepare(
        "INSERT INTO write_receipts(id,created_at) VALUES('expired-receipt',0)",
      )
      .run();
    await withRuntime(test.env, async () => {
      await commitBatch([
        statement("INSERT INTO public_stats(id) VALUES('recent-receipt')"),
      ]);
      const beforeMaintenance = await statement(
        "SELECT count(*) AS n FROM write_receipts",
      ).first<number>("n");
      await scheduled(MAINTENANCE_CRON);
      expect(
        await statement(
          "SELECT id FROM audit_logs WHERE id='old-important'",
        ).first(),
      ).toBeNull();
      expect(
        await statement(
          "SELECT id FROM write_receipts WHERE id='expired-receipt'",
        ).first(),
      ).toBeNull();
      expect(
        await statement(
          "SELECT count(*) AS n FROM write_receipts",
        ).first<number>("n"),
      ).toBe((beforeMaintenance ?? 0) - 1);
    });
  });
});
