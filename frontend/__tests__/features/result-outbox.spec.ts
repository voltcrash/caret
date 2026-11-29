import { expect, it, vi } from "vite-plus/test";
import {
  createResultOutbox,
  createOutboxStorage,
  type PendingResult,
} from "../../src/features/typing/history/outbox.client";
import { requireApplication } from "../../src/app/application";
import type { CompletedEvent } from "@caret/schemas/results";

const loadSubmitter = vi.hoisted(() => vi.fn());
vi.mock("../../src/features/typing/runtime/result/saving", () => {
  loadSubmitter();
  return { saveResult: vi.fn() };
});

it("keeps result submission code unloaded when the outbox is empty", async () => {
  const { retrySavingResult } =
    await import("../../src/features/typing/runtime/result/retry");
  const account = requireApplication().accountData;
  account.setActor(crypto.randomUUID());
  try {
    await retrySavingResult();
    expect(loadSubmitter).not.toHaveBeenCalled();
  } finally {
    account.setActor(null);
  }
});

it("does not resurrect another tab's acknowledged result", async () => {
  const actor = `ack-${crypto.randomUUID()}`;
  const first = createResultOutbox(createOutboxStorage(actor));
  await first.add({ result: { hash: "a" } as CompletedEvent });
  const second = createResultOutbox(createOutboxStorage(actor));
  await second.load();
  await first.remove("a");
  await second.add({ result: { hash: "b" } as CompletedEvent });
  const loaded = createResultOutbox(createOutboxStorage(actor));
  await loaded.load();
  expect(loaded.entries().map((entry) => entry.result.hash)).toEqual(["b"]);
  await loaded.clear();
});

it("keeps unrelated pending results from another tab and isolates actors", async () => {
  const actor = `outbox-${crypto.randomUUID()}`;
  const first = createResultOutbox(createOutboxStorage(actor));
  const second = createResultOutbox(createOutboxStorage(actor));
  await Promise.all([first.load(), second.load()]);
  await Promise.all([
    first.add({ result: { hash: "a" } as CompletedEvent }),
    second.add({ result: { hash: "b" } as CompletedEvent }),
  ]);
  await first.remove("a");
  const reloaded = createResultOutbox(createOutboxStorage(actor));
  await reloaded.load();
  expect(reloaded.entries().map((entry) => entry.result.hash)).toEqual(["b"]);
  const other = createResultOutbox(createOutboxStorage(`${actor}-other`));
  await other.load();
  expect(other.entries()).toEqual([]);
  await reloaded.clear();
});

it("retains memory entries and retries a failed read without overwriting older pending work", async () => {
  let readable = false;
  let disk: PendingResult[] = [{ result: { hash: "old" } as CompletedEvent }];
  const queue = createResultOutbox({
    read: async () => {
      if (!readable) throw new Error("unavailable");
      return structuredClone(disk);
    },
    write: async (entries) => {
      disk = structuredClone(entries);
    },
  });
  await expect(
    queue.add({ result: { hash: "new" } as CompletedEvent }),
  ).rejects.toThrow("unavailable");
  expect(disk.map((entry) => entry.result.hash)).toEqual(["old"]);
  readable = true;
  await queue.add({ result: { hash: "new" } as CompletedEvent });
  expect(disk.map((entry) => entry.result.hash)).toEqual(["old", "new"]);
});

it("retains multiple failed results across reload and removes only acknowledged results", async () => {
  let disk: PendingResult[] = [];
  const storage = {
    read: async () => structuredClone(disk),
    write: async (entries: PendingResult[]) => {
      disk = structuredClone(entries);
    },
  };
  const first = createResultOutbox(storage);
  await Promise.all([
    first.add({ result: { hash: "one" } as CompletedEvent }),
    first.add({ result: { hash: "two" } as CompletedEvent }),
  ]);
  const reloaded = createResultOutbox(storage);
  await reloaded.load();
  expect(reloaded.entries().map((entry) => entry.result.hash)).toEqual([
    "one",
    "two",
  ]);
  await reloaded.remove("one");
  expect(disk.map((entry) => entry.result.hash)).toEqual(["two"]);
  await reloaded.clear();
  expect(disk).toEqual([]);
});
