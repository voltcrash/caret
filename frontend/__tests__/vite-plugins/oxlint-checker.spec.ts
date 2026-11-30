import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vite-plus/test";
import type { ViteDevServer } from "vite";

vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  const spawn = vi.fn();
  return { ...actual, spawn, default: { ...actual, spawn } };
});

import { spawn } from "child_process";
import { oxlintChecker } from "../../vite-plugins/oxlint-checker";

afterEach(() => vi.restoreAllMocks());

type Child = EventEmitter & {
  stdout: EventEmitter;
  stderr: EventEmitter;
  kill: ReturnType<typeof vi.fn>;
};

async function start(typeAware?: boolean): Promise<Child[]> {
  const children: Child[] = [];
  vi.mocked(spawn).mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: vi.fn(),
    });
    children.push(child);
    return child as unknown as ReturnType<typeof spawn>;
  });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  const configure = oxlintChecker({ typeAware }).configureServer;
  if (typeof configure !== "function") throw new Error("Missing server hook");
  await configure.call(
    {} as never,
    {
      watcher: { on: vi.fn() },
    } as unknown as ViteDevServer,
  );
  return children;
}

it("runs the type-aware pass in agent format after a clean fast pass", async () => {
  const children = await start();
  expect(spawn).toHaveBeenLastCalledWith(
    "vp",
    ["lint", ".", "--format", "agent"],
    expect.any(Object),
  );
  children[0]?.emit("close", 0);
  await vi.waitFor(() => expect(children).toHaveLength(2));
  expect(spawn).toHaveBeenLastCalledWith(
    "vp",
    ["lint", ".", "--format", "agent", "--type-check", "--type-aware"],
    expect.any(Object),
  );
  children[1]?.stdout.emit("data", Buffer.from("src/file.ts:3:4: error x\n"));
  children[1]?.emit("close", 1);
  await vi.waitFor(() =>
    expect(console.log).toHaveBeenLastCalledWith("src/file.ts:3:4: error x\n"),
  );
});

it("skips the type-aware pass when the fast pass fails", async () => {
  const children = await start();
  children[0]?.emit("close", 1);
  await Promise.resolve();
  await Promise.resolve();
  expect(children).toHaveLength(1);
});
