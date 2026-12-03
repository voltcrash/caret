import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { z } from "zod";

const historyPath = "/_asset-history.json";
const safePath =
  /^\/(?:assets|js|css|webfonts)\/[\w.-]+\.(?:js|css|woff2|wasm)$/;
const legacyHashed =
  /^\/(?:js|css|webfonts)\/[\w.-]+\.[\w-]{8}\.(?:js|css|woff2|wasm)$/;
// Tabs older than this many deployments get the stale-build reload prompt.
export const retainedDeployments = 20;
const historySchema = z.object({
  files: z.record(
    z.string().regex(safePath),
    z.string().regex(/^[a-f0-9]{64}$/),
  ),
  // Ledgers written before retention lack these and fall back to the live graph.
  deployment: z.number().int().nonnegative().optional(),
  shipped: z
    .record(z.string().regex(safePath), z.number().int().nonnegative())
    .optional(),
});
const digest = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");
export type PreviousAssets = {
  /** The live deployment's number; the next build ships as this plus one. */
  deployment: number;
  /** Retained files with the last deployment that shipped each. */
  files: Map<string, { bytes: Uint8Array; shipped: number }>;
};

/** Capture only public content-addressed files, never documents, RPCs or sessions. */
export async function snapshotAssets(
  origin: string,
  request: typeof fetch = fetch,
): Promise<PreviousAssets> {
  const get = async (path: string): Promise<Response> =>
    await request(new URL(path, origin), {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(30_000),
    });
  const version = async (): Promise<string> => {
    const response = await get("/version.json");
    if (!response.ok) {
      throw new Error("Cannot identify the previous deployment");
    }
    return z.object({ version: z.string() }).parse(await response.json())
      .version;
  };
  const before = await version();
  const history = await get(historyPath);
  if (!history.ok && history.status !== 404) {
    throw new Error("Cannot read previous public asset history");
  }
  const ledger = history.ok
    ? historySchema.parse(await history.json())
    : undefined;
  const deployment = ledger?.deployment ?? 0;
  // A numbered ledger says what to retain. Otherwise crawl the live graph,
  // limited to files an older ledger verifies when there is one.
  const retained = ledger?.deployment === undefined ? undefined : ledger;
  const known = ledger?.files;
  const crawl = (source: string, base: string): string[] =>
    references(source, base, origin).filter(
      (path) => known === undefined || path in known,
    );
  const files: PreviousAssets["files"] = new Map();
  const pending = Object.keys(retained?.files ?? {}).filter(
    (path) =>
      deployment - (retained?.shipped?.[path] ?? 0) < retainedDeployments,
  );
  if (retained === undefined) {
    const html = await get("/");
    if (!html.ok) {
      throw new Error(
        "Cannot capture the legacy document's public asset references",
      );
    }
    pending.push(...crawl(await html.text(), origin));
    if (pending.length === 0) {
      throw new Error("Previous legacy asset graph is empty");
    }
  }
  while (pending.length > 0) {
    const paths = [...new Set(pending.splice(0, 8))].filter(
      (path) => !files.has(path),
    );
    if (files.size + paths.length > 18_000) {
      throw new Error(
        "Review asset compatibility retention before exceeding the delivery limit",
      );
    }
    const batch = await Promise.all(
      paths.map(async (path) => {
        const response = await get(path);
        if (!response.ok) {
          throw new Error(`Previous asset unavailable: ${path}`);
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (known !== undefined && digest(bytes) !== known[path]) {
          throw new Error(`Previous asset changed: ${path}`);
        }
        return { path, bytes };
      }),
    );
    for (const { path, bytes } of batch) {
      files.set(path, {
        bytes,
        shipped: retained?.shipped?.[path] ?? deployment,
      });
      if (retained === undefined && /\.(?:js|css)$/.test(path)) {
        pending.push(
          ...crawl(new TextDecoder().decode(bytes), new URL(path, origin).href),
        );
      }
    }
  }
  if ((await version()) !== before) {
    throw new Error("Deployment changed during asset capture; rebuild");
  }
  return { deployment, files };
}

function references(source: string, base: string, origin: string): string[] {
  const matches = source.matchAll(
    /["'`(]([^"'`\s()<>]+\.(?:js|css|woff2|wasm))(?:[?#][^"'`\s()<>]*)?["'`)]/g,
  );
  return [...matches]
    .flatMap((match) => (match[1] ?? "").split(","))
    .flatMap((value) => {
      const url = new URL(
        value,
        /^(?:assets|js|css|webfonts)\//.test(value) ? origin : base,
      );
      const versioned =
        legacyHashed.test(url.pathname) ||
        (url.pathname.startsWith("/assets/") && safePath.test(url.pathname));
      return url.origin === new URL(origin).origin && versioned
        ? [url.pathname]
        : [];
    });
}

/** Append retained previous files to the new artifact and publish their integrity index. */
export async function preserveAssets(
  directory: string,
  previous: PreviousAssets,
): Promise<void> {
  const deployment = previous.deployment + 1;
  for (const [path, { bytes }] of previous.files) {
    if (!safePath.test(path)) {
      throw new Error("Unsafe public compatibility asset path");
    }
    const target = resolve(directory, `.${path}`);
    try {
      const current = await readFile(target);
      if (digest(current) !== digest(bytes)) {
        throw new Error(`Content-addressed asset collision: ${path}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }
  }
  const latest = new Map(
    [...previous.files].map(([path, file]) => [path, file.shipped]),
  );
  for (const name of await readdir(resolve(directory, "assets"))) {
    if (/\.(?:js|css|woff2|wasm)$/.test(name)) {
      latest.set(`/assets/${name}`, deployment);
    }
  }
  const files: Record<string, string> = {};
  const shipped: Record<string, number> = {};
  for (const path of [...latest.keys()].sort()) {
    files[path] = digest(await readFile(resolve(directory, `.${path}`)));
    shipped[path] = latest.get(path) as number;
  }
  await writeFile(
    resolve(directory, `.${historyPath}`),
    `${JSON.stringify({ deployment, files, shipped })}\n`,
  );
}
