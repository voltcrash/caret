import type { Plugin } from "vite";
import { spawn, type ChildProcess } from "child_process";

export type OxlintCheckerOptions = {
  /** Debounce delay in milliseconds before running lint after file changes. @default 125 */
  debounceDelay?: number;
  /** Run type-aware checks after a clean fast pass. @default true */
  typeAware?: boolean;
  /** File extensions to watch for changes. @default ['.ts', '.tsx', '.js', '.jsx'] */
  extensions?: string[];
};

/** Dev-server lint watcher: prints `vp lint` output to the terminal on change. */
export function oxlintChecker(options: OxlintCheckerOptions = {}): Plugin {
  const {
    debounceDelay = 125,
    typeAware = true,
    extensions = [".ts", ".tsx", ".js", ".jsx"],
  } = options;

  let currentProcess: ChildProcess | null = null;
  let debounceTimer: NodeJS.Timeout | null = null;
  let currentRunId = 0;

  const killCurrentProcess = (): boolean => {
    if (currentProcess === null) return false;
    currentProcess.kill();
    currentProcess = null;
    return true;
  };

  const clearDebounceTimer = (): void => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  /** Runs `vp lint . --format agent ...args`, tracked as the current process. */
  const runLintProcess = async (
    args: string[],
  ): Promise<{ code: number | null; output: string }> =>
    new Promise((resolve) => {
      const childProcess = spawn(
        "vp",
        ["lint", ".", "--format", "agent", ...args],
        { cwd: process.cwd(), env: process.env },
      );
      currentProcess = childProcess;
      let output = "";
      const release = (): void => {
        if (currentProcess === childProcess) currentProcess = null;
      };
      childProcess.stdout?.on("data", (data: Buffer) => {
        output += data.toString();
      });
      childProcess.stderr?.on("data", (data: Buffer) => {
        output += data.toString();
      });
      childProcess.on("error", (error: Error) => {
        release();
        resolve({ code: 1, output: `${output}\nError: ${error.message}` });
      });
      childProcess.on("close", (code: number | null) => {
        release();
        resolve({ code, output });
      });
    });

  const runOxlint = async (): Promise<void> => {
    const wasKilled = killCurrentProcess();
    const runId = ++currentRunId;
    console.log(
      wasKilled
        ? "\x1b[36mRunning oxlint...\x1b[0m \x1b[90m(killed previous process)\x1b[0m"
        : "\x1b[36mRunning oxlint...\x1b[0m",
    );

    // Fast pass first; type-aware checks only run once it is clean.
    const fast = await runLintProcess([]);
    if (runId !== currentRunId) return;
    if (fast.output) console.log(fast.output);
    if (fast.code !== 0 || !typeAware) return;

    console.log("\x1b[36mRunning type-aware checks...\x1b[0m");
    const typed = await runLintProcess(["--type-check", "--type-aware"]);
    if (runId !== currentRunId) return;
    if (typed.output) console.log(typed.output);
  };

  return {
    name: "vite-plugin-oxlint-checker",
    apply: "serve",

    configureServer(server) {
      void runOxlint();
      server.watcher.on("change", (file: string) => {
        if (!extensions.some((ext) => file.endsWith(ext))) return;
        clearDebounceTimer();
        debounceTimer = setTimeout(() => void runOxlint(), debounceDelay);
      });
    },

    closeBundle() {
      killCurrentProcess();
      clearDebounceTimer();
    },
  };
}
