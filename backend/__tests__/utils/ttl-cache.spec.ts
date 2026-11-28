import { describe, expect, it, vi } from "vite-plus/test";
import { cacheWithTTL } from "../../src/utils/ttl-cache";

describe("cacheWithTTL", () => {
  it("does not cache failed reads", async () => {
    const fn = vi
      .fn<() => Promise<string[]>>()
      .mockRejectedValueOnce(new Error("db down"))
      .mockResolvedValueOnce(["ok"]);
    const read = cacheWithTTL(60_000, fn);

    await expect(read()).rejects.toThrow("db down");
    await expect(read()).resolves.toEqual(["ok"]);
    await expect(read()).resolves.toEqual(["ok"]);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("isolates cached values per scope key", async () => {
    let scope = { id: "env-a" };
    const fn = vi.fn(async () => [scope.id]);
    const read = cacheWithTTL(60_000, fn, () => scope);

    await expect(read()).resolves.toEqual(["env-a"]);
    scope = { id: "env-b" };
    await expect(read()).resolves.toEqual(["env-b"]);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
