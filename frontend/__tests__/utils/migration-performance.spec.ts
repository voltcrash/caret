import { describe, expect, it } from "vite-plus/test";
import { summarize } from "../../scripts/migration-performance";

describe("migration performance gates", () => {
  it("uses nearest-rank percentiles without mutating raw sample order", () => {
    const samples = [5, 1, 3, 2, 4];
    expect(summarize(samples)).toEqual({ median: 3, p95: 5, min: 1, max: 5 });
    expect(samples).toEqual([5, 1, 3, 2, 4]);
  });

  it("rejects missing, too few, negative and non-finite measurements", () => {
    for (const samples of [
      [],
      [1, 2],
      [-1, 1, 2, 3, 4],
      [Infinity, 1, 2, 3, 4],
      [NaN, 1, 2, 3, 4],
    ]) {
      expect(() => summarize(samples)).toThrow();
    }
  });
});
