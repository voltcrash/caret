import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getDefaultConfig } from "@caret/web-shared/config/default-config";
import {
  initialTypingCookie,
  previewSettings,
} from "../../src/ts/config/typing-preview-settings";
import { icons } from "../../src/components/icons/data";
import { createWorkerd } from "./workerd";

describe("Start document and response policy in workerd", () => {
  let mf: Awaited<ReturnType<typeof createWorkerd>>;
  beforeAll(async () => {
    mf = await createWorkerd();
  });
  afterAll(async () => await mf?.dispose());

  it("allows supported content/image origins without widening script, frame or font policy", async () => {
    const response = await mf.dispatchFetch("http://localhost:3000/");
    await response.text();
    const policy = response.headers.get("Content-Security-Policy") ?? "";
    const directives = new Map(
      policy.split(";").map((part) => {
        const [name, ...sources] = part.trim().split(/\s+/);
        return [name, sources] as const;
      }),
    );
    expect(directives.get("connect-src")).toEqual(
      expect.arrayContaining([
        "'self'",
        "https://challenges.cloudflare.com",
        "https://poetrydb.org",
        "https://*.wikipedia.org",
      ]),
    );
    for (const broadSource of ["*", "http:", "https:", "ws:", "wss:"]) {
      expect(directives.get("connect-src")).not.toContain(broadSource);
    }
    expect(directives.get("img-src")).toEqual([
      "'self'",
      "data:",
      "http:",
      "https:",
    ]);
    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("font-src")).toEqual(["'self'", "data:"]);
    expect(directives.get("frame-src")).toEqual([
      "https://challenges.cloudflare.com",
    ]);
    expect(directives.get("script-src")).toHaveLength(4);
    expect(directives.get("script-src")).toEqual([
      "'self'",
      "'wasm-unsafe-eval'",
      "https://challenges.cloudflare.com",
      expect.stringMatching(/^'nonce-[^']+'$/),
    ]);
    expect(directives.get("script-src")).not.toContain("'unsafe-eval'");
  });

  it("renders static fallbacks and gives every executable script a fresh CSP nonce", async () => {
    const response = await mf.dispatchFetch(
      "http://localhost:3000/leaderboards",
    );
    const html = await response.text();
    const csp = response.headers.get("Content-Security-Policy") ?? "";
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeDefined();
    expect(csp).not.toContain("script-src 'unsafe-inline'");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Request-Id")).not.toBeNull();
    const version = await mf.dispatchFetch(
      "http://localhost:3000/version.json",
    );
    expect(response.headers.get("X-Caret-Build")).toBe(
      ((await version.json()) as { version: string }).version,
    );
    expect(html).not.toContain("__caretEarlyTyping");
    expect(html).toContain("<noscript data-nosnippet>");
    expect(html).toContain('id="nocss"');
    expect(html).toContain("reinstallServiceWorker()");
    const scripts = [...html.matchAll(/<script\b([^>]*)>/g)];
    expect(scripts.length).toBeGreaterThan(2);
    for (const script of scripts) {
      expect(script[1]).toContain(`nonce="${nonce}"`);
    }
    const warnings = readFileSync(
      resolve(import.meta.dirname, "../../src/html/warnings.html"),
      "utf8",
    );
    const handlers = [...warnings.matchAll(/onclick="([^"]+)"/g)];
    expect(handlers).toHaveLength(1);
    const hash = createHash("sha256")
      .update(handlers[0]?.[1] ?? "")
      .digest("base64");
    expect(csp).toContain(`script-src-attr 'unsafe-hashes' 'sha256-${hash}'`);
    const next = await mf.dispatchFetch("http://localhost:3000/leaderboards");
    expect(next.headers.get("Content-Security-Policy")).not.toBe(csp);
    await next.text();
  });

  it("preloads the saved language in the typing document", async () => {
    const cookie = encodeURIComponent(
      JSON.stringify({
        version: 2,
        seed: 1,
        key: "a".repeat(64),
        engineHash: "b".repeat(64),
        words: ["bonjour"],
        settings: {
          ...previewSettings(getDefaultConfig()),
          language: "french",
        },
      }),
    );
    const response = await mf.dispatchFetch("http://localhost:3000/", {
      headers: { cookie: `${initialTypingCookie}=${cookie}` },
    });
    const html = await response.text();
    expect(html).toMatch(
      /<link[^>]+href="\/languages\/french\.json\?v=[a-f0-9]{16}"/,
    );
    expect(html).not.toContain('href="/languages/english.json?');
    expect(html).toContain("__caretEarlyTyping");
  });

  it("serves the document fonts, icon and manifest", async () => {
    for (const path of [
      "/webfonts/RobotoMono-Regular.woff2",
      "/webfonts/LexendDeca-Regular.woff2",
      "/images/favicon/caret.svg",
      "/manifest.json",
    ]) {
      const asset = await mf.dispatchFetch(`http://localhost:3000${path}`);
      expect(asset.status).toBe(200);
      await asset.arrayBuffer();
    }
  });

  it("renders icon paths in SSR without icon font downloads", async () => {
    const response = await mf.dispatchFetch(
      "http://localhost:3000/leaderboards",
    );
    const html = await response.text();
    expect(html).toContain(icons.solid["fa-crown"].path);
    expect(html).toContain("<svg");
    expect(html).toContain("data-tsr-inline-css");
    expect(html).not.toContain("fa-solid-900");
    expect(html).not.toMatch(/font-family:[^;{}]*Font Awesome/);
  });

  it("preserves popup and standalone 404 URLs", async () => {
    const popup = await mf.dispatchFetch(
      "http://localhost:3000/oauth-callback.html?requestId=fixture",
    );
    expect(popup.status).toBe(200);
    expect(popup.headers.get("Cache-Control")).toBe("no-store");
    expect(await popup.text()).toContain("Sign in | Caret");
    const missing = await mf.dispatchFetch("http://localhost:3000/404.html");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain("Ooops! Looks like this page");
  });

  it("keeps session rate-limit headers off the SSR login document", async () => {
    const response = await mf.dispatchFetch("http://localhost:3000/login");
    expect(response.status).toBe(200);
    expect(response.headers.get("X-RateLimit-Limit")).toBeNull();
  });

  it("bounds streamed auth bodies without dropping response policy", async () => {
    const response = await mf.dispatchFetch(
      "http://localhost:3000/api/auth/sign-out",
      {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ padding: "x".repeat(102_400) }),
      },
    );
    expect(response.status).toBe(413);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("degrades public reads inline without exposing database details", async () => {
    const db = await mf.getDatabase("b");
    await db.prepare("DROP TABLE leaderboard_snapshots").run();
    await db.prepare("DROP TABLE leaderboard_generations").run();
    const worker = await mf.getWorker("b");
    const response = await worker.fetch("http://localhost:3000/leaderboards");
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("All-time english time 15 leaderboard");
    expect(html).not.toContain("<table");
    expect(html).not.toContain("no such table");
    expect(html).not.toContain("stage-one-local-only-secret");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
