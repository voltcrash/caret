import { envValue } from "../runtime/env";
import { MILLISECONDS_IN_DAY } from "@caret/util/date-and-time";
export { sanitizeString } from "@caret/util/strings";
import type { ServiceContext } from "../services/context";

export function identity(value: unknown): string {
  return Object.prototype.toString
    .call(value)
    .replace(/^\[object\s+([a-z]+)\]$/i, "$1")
    .toLowerCase();
}

type AgentLog = {
  ip: string;
  agent: string;
};

export function buildAgentLog(client: ServiceContext["client"]): AgentLog {
  return { ip: client.ip, agent: client.userAgent ?? "unknown" };
}

// Patterns come from configuration rules, so the set stays small.
const compiledPatterns = new Map<string, RegExp>();

export function matchesAPattern(text: string, pattern: string): boolean {
  let regex = compiledPatterns.get(pattern);
  if (regex === undefined) {
    regex = new RegExp(`^${pattern}$`);
    compiledPatterns.set(pattern, regex);
  }
  return regex.test(text);
}

export function kogascore(wpm: number, acc: number, timestamp: number): number {
  // its safe to round after multiplying by 100 (99.99 * 100 rounded will be 9999 not 100)
  // rounding is necessary to protect against floating point errors
  const normalizedWpm = Math.round(wpm * 100);
  const normalizedAcc = Math.round(acc * 100);

  const padAmount = 100000;
  const firstPart = (padAmount + normalizedWpm) * padAmount;
  const secondPart = (firstPart + normalizedAcc) * padAmount;

  const currentDayTimeMilliseconds =
    timestamp - (timestamp % MILLISECONDS_IN_DAY);
  const todayMilliseconds = timestamp - currentDayTimeMilliseconds;

  return (
    secondPart + Math.floor((MILLISECONDS_IN_DAY - todayMilliseconds) / 1000)
  );
}

export function isDevEnvironment(): boolean {
  return envValue("MODE") === "dev";
}

export function getFrontendUrl(): string {
  if (isDevEnvironment()) {
    return envValue("FRONTEND_URL") ?? "http://localhost:3000";
  }

  const frontendUrl = envValue("FRONTEND_URL");
  if (frontendUrl === undefined || frontendUrl === "") {
    throw new Error("FRONTEND_URL must be configured for production links");
  }
  return frontendUrl;
}

export function omit<T extends object, K extends keyof T>(
  obj: T,
  keys: K[],
): Omit<T, K> {
  const result = { ...obj };
  for (const key of keys) {
    Reflect.deleteProperty(result, key);
  }
  return result;
}

export function isPlainObject(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
