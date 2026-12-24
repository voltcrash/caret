import { z } from "zod";

const Samples = z.array(z.number().nonnegative()).min(5);

export function summarize(input: readonly number[]): {
  median: number;
  p95: number;
  min: number;
  max: number;
} {
  const samples = Samples.parse(input).sort((a, b) => a - b);
  const at = (quantile: number): number =>
    samples[Math.ceil(samples.length * quantile) - 1] as number;
  return {
    median: at(0.5),
    p95: at(0.95),
    min: samples[0] as number,
    max: samples.at(-1) as number,
  };
}
