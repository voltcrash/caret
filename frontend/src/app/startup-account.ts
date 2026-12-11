export type StartupAccount = {
  name: string;
  level: number;
};

const STARTUP_ACCOUNT_KEY = "startupAccount";

function isValidStartupAccount(value: unknown): value is StartupAccount {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const name = candidate["name"];
  const level = candidate["level"];
  return (
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= 64 &&
    !/[\x00-\x1f\x7f\\"]/.test(name) &&
    typeof level === "number" &&
    Number.isInteger(level) &&
    level >= 0
  );
}

/** Non-sensitive display cache (username + level) used only for instant header paint. */
export function readStartupAccount(): StartupAccount | undefined {
  try {
    const raw = localStorage.getItem(STARTUP_ACCOUNT_KEY);
    if (raw === null) return undefined;
    const parsed: unknown = JSON.parse(raw);
    return isValidStartupAccount(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function saveStartupAccount(account: StartupAccount): void {
  if (!isValidStartupAccount(account)) return;
  try {
    localStorage.setItem(STARTUP_ACCOUNT_KEY, JSON.stringify(account));
    const root = document.documentElement;
    root.style.setProperty(
      "--startup-account-name",
      JSON.stringify(account.name),
    );
    root.style.setProperty(
      "--startup-account-level",
      JSON.stringify(String(account.level)),
    );
    root.dataset["startupAccount"] = "1";
  } catch {
    // storage may be unavailable
  }
}

export function clearStartupAccount(): void {
  try {
    localStorage.removeItem(STARTUP_ACCOUNT_KEY);
    const root = document.documentElement;
    delete root.dataset["startupAccount"];
    root.style.removeProperty("--startup-account-name");
    root.style.removeProperty("--startup-account-level");
  } catch {
    // storage may be unavailable
  }
}
