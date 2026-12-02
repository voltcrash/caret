import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect, it, vi } from "vite-plus/test";
import {
  preserveAssets,
  retainedDeployments,
  snapshotAssets,
} from "../../scripts/preserve-assets";

const origin = "https://fixture.test";
const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");
function fixture(files: Record<string, string>): {
  request: typeof fetch;
  paths: string[];
} {
  const paths: string[] = [];
  const request: typeof fetch = vi.fn(async (input, options) => {
    expect(options?.credentials).toBe("omit");
    const path = new URL(String(input)).pathname;
    paths.push(path);
    const text =
      path === "/version.json" ? '{"version":"previous-build"}' : files[path];
    return new Response(text ?? "missing", {
      status: text === undefined ? 404 : 200,
    });
  });
  return { request, paths };
}

it("captures the legacy lazy JS/CSS/font graph without fetching private routes", async () => {
  const { request, paths } = fixture({
    "/": '<script type="module" src="/js/main.1234abcd.js"></script>',
    "/js/main.1234abcd.js":
      'import("./lazy.abcd1234.js"); const deps="js/lazy.abcd1234.js,css/lazy.1234abcd.css".split(","); const api="/api/private.js";',
    "/js/lazy.abcd1234.js": "export default 1;",
    "/css/lazy.1234abcd.css":
      "@font-face{src:url(../webfonts/font.abcd1234.woff2)}",
    "/webfonts/font.abcd1234.woff2": "font bytes",
  });
  const assets = await snapshotAssets(origin, request);
  expect(assets.deployment).toBe(0);
  expect([...assets.files.keys()].sort()).toEqual([
    "/css/lazy.1234abcd.css",
    "/js/lazy.abcd1234.js",
    "/js/main.1234abcd.js",
    "/webfonts/font.abcd1234.woff2",
  ]);
  expect(paths.some((path) => path.startsWith("/api/"))).toBe(false);
  expect(paths.filter((path) => path === "/version.json")).toHaveLength(2);
});

it("uses Start's public integrity index without assuming a filename hash length", async () => {
  const path = "/assets/module-long-build-hash.js";
  const source = "export default 1;";
  const { request, paths } = fixture({
    "/_asset-history.json": JSON.stringify({
      deployment: 3,
      files: { [path]: hash(source) },
      shipped: { [path]: 3 },
    }),
    [path]: source,
  });
  const assets = await snapshotAssets(origin, request);
  expect(assets.deployment).toBe(3);
  expect([...assets.files.keys()]).toEqual([path]);
  expect(paths).not.toContain("/");
  const invalid = fixture({
    "/_asset-history.json": JSON.stringify({
      deployment: 3,
      files: { [path]: hash("other bytes") },
      shipped: { [path]: 3 },
    }),
    [path]: source,
  });
  await expect(snapshotAssets(origin, invalid.request)).rejects.toThrow(
    "Previous asset changed",
  );
});

it("fails closed for a missing dependency and for non-public history entries", async () => {
  const missing = fixture({
    "/": '<script src="/js/main.1234abcd.js"></script>',
  });
  await expect(snapshotAssets(origin, missing.request)).rejects.toThrow(
    "Previous asset unavailable",
  );
  const privateHistory = fixture({
    "/_asset-history.json": JSON.stringify({
      files: { "/_serverFn/private": hash("secret") },
    }),
  });
  await expect(
    snapshotAssets(origin, privateHistory.request),
  ).rejects.toThrow();
});

it("retains previous files in the artifact and rejects conflicting content-addressed URLs", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "caret-previous-assets-"));
  try {
    await mkdir(resolve(directory, "assets"));
    await writeFile(resolve(directory, "assets/new-anyhash.js"), "new build");
    const previous = {
      deployment: 4,
      files: new Map([
        [
          "/js/main.1234abcd.js",
          { bytes: new TextEncoder().encode("old build"), shipped: 2 },
        ],
      ]),
    };
    await preserveAssets(directory, previous);
    expect(
      await readFile(resolve(directory, "js/main.1234abcd.js"), "utf8"),
    ).toBe("old build");
    expect(
      JSON.parse(
        await readFile(resolve(directory, "_asset-history.json"), "utf8"),
      ),
    ).toEqual({
      deployment: 5,
      files: {
        "/assets/new-anyhash.js": hash("new build"),
        "/js/main.1234abcd.js": hash("old build"),
      },
      shipped: { "/assets/new-anyhash.js": 5, "/js/main.1234abcd.js": 2 },
    });
    await expect(
      preserveAssets(directory, {
        deployment: 5,
        files: new Map([
          [
            "/assets/new-anyhash.js",
            { bytes: new TextEncoder().encode("different"), shipped: 5 },
          ],
        ]),
      }),
    ).rejects.toThrow("collision");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("retains matched Wasm/glue from the public graph and verifies their bytes", async () => {
  const wasm = "\0asm\u0001\0\0\0";
  const glue =
    'export const wasm = new URL("./engine-oldhash.wasm", import.meta.url);';
  const old = fixture({
    "/": '<script src="/assets/engine-oldhash.js"></script>',
    "/assets/engine-oldhash.js": glue,
    "/assets/engine-oldhash.wasm": wasm,
  });
  const previous = await snapshotAssets(origin, old.request);
  expect([...previous.files.keys()].sort()).toEqual([
    "/assets/engine-oldhash.js",
    "/assets/engine-oldhash.wasm",
  ]);
  const directory = await mkdtemp(resolve(tmpdir(), "caret-wasm-history-"));
  try {
    await mkdir(resolve(directory, "assets"));
    await writeFile(
      resolve(directory, "assets/engine-newhash.wasm"),
      `${wasm}new revision`,
    );
    await preserveAssets(directory, previous);
    const files = JSON.parse(
      await readFile(resolve(directory, "_asset-history.json"), "utf8"),
    ) as { deployment: number; files: Record<string, string> };
    expect(files.deployment).toBe(1);
    expect(files.files).toMatchObject({
      "/assets/engine-oldhash.js": hash(glue),
      "/assets/engine-oldhash.wasm": hash(wasm),
      "/assets/engine-newhash.wasm": hash(`${wasm}new revision`),
    });
    const retained = fixture({
      "/_asset-history.json": JSON.stringify(files),
      "/assets/engine-oldhash.js": glue,
      "/assets/engine-oldhash.wasm": wasm,
      "/assets/engine-newhash.wasm": `${wasm}new revision`,
    });
    expect(
      (await snapshotAssets(origin, retained.request)).files.get(
        "/assets/engine-oldhash.wasm",
      )?.bytes,
    ).toEqual(new TextEncoder().encode(wasm));
    const corrupted = fixture({
      "/_asset-history.json": JSON.stringify({
        deployment: 1,
        files: { "/assets/engine-oldhash.wasm": hash(wasm) },
        shipped: { "/assets/engine-oldhash.wasm": 1 },
      }),
      "/assets/engine-oldhash.wasm": "wrong engine",
    });
    await expect(snapshotAssets(origin, corrupted.request)).rejects.toThrow(
      "Previous asset changed",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("retires files no deployment shipped within the retention window", async () => {
  const live = retainedDeployments + 5;
  const recent = "/assets/recent-hash.js";
  const stale = "/assets/stale-hash.js";
  const { request, paths } = fixture({
    "/_asset-history.json": JSON.stringify({
      deployment: live,
      files: { [recent]: hash("recent"), [stale]: hash("stale") },
      shipped: { [recent]: live - retainedDeployments + 1, [stale]: 5 },
    }),
    [recent]: "recent",
    [stale]: "stale",
  });
  const assets = await snapshotAssets(origin, request);
  expect([...assets.files]).toEqual([
    [
      recent,
      {
        bytes: new TextEncoder().encode("recent"),
        shipped: live - retainedDeployments + 1,
      },
    ],
  ]);
  expect(paths).not.toContain(stale);
});

it("replaces a ledger without deployment numbers with its live graph", async () => {
  const live = 'const font = "Font.woff2"; export default 1;';
  const { request, paths } = fixture({
    "/_asset-history.json": JSON.stringify({
      files: {
        "/assets/ancient-hash.js": hash("ancient"),
        "/assets/live-hash.js": hash(live),
      },
    }),
    "/": '<script type="module" src="/assets/live-hash.js"></script>',
    "/assets/live-hash.js": live,
  });
  const assets = await snapshotAssets(origin, request);
  expect(assets.deployment).toBe(0);
  expect([...assets.files.keys()]).toEqual(["/assets/live-hash.js"]);
  // Unlisted look-alikes such as bare font names are never fetched.
  expect(paths).not.toContain("/assets/Font.woff2");
  expect(paths).not.toContain("/assets/ancient-hash.js");
});
