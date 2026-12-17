import { initialTyping } from "./vite-plugins/initial-typing";
import { envConfig } from "./vite-plugins/env-config";
import { languageHash, languageHashes } from "./vite-plugins/language-hashes";
import { resolveBuildId, startVersionFile } from "./vite-plugins/build-id";
import { defineConfig, loadEnv, type Plugin } from "vite-plus";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/solid-start/plugin/vite";
import solid from "vite-plugin-solid";
import tailwindcss from "@tailwindcss/vite";
import { frontendLint } from "./lint.config";
import { prepareTypingEngine } from "./vite-plugins/typing-engine";
import { fontStyles } from "./vite-plugins/font-styles";
import { workerNodeBuiltins } from "./vite-plugins/worker-node-builtins";
import { apiDocs } from "./vite-plugins/api-docs";
import { startWebManifest } from "./vite-plugins/web-manifest";
import { startServiceWorker } from "./vite-plugins/service-worker";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import {
  clientOnlyDataFiles,
  clientOnlyFeatureFiles,
  ssrSafeLegacyFiles,
} from "./vite-plugins/import-boundaries";

/** Opt-in dev-server tooling: DEV_LINT=fast|true, DEV_INSPECT=true. */
async function devPlugins(env: Record<string, string>): Promise<Plugin[]> {
  const plugins: Plugin[] = [];
  const lint = env["DEV_LINT"];
  if (lint === "true" || lint === "fast") {
    const { oxlintChecker } = await import("./vite-plugins/oxlint-checker");
    plugins.push(
      oxlintChecker({
        debounceDelay: 750,
        typeAware: lint === "true",
      }),
    );
  }
  if (env["DEV_INSPECT"] === "true") {
    const { default: inspect } = await import("vite-plugin-inspect");
    plugins.push(inspect());
  }
  return plugins;
}

export default defineConfig(async ({ mode, command }) => {
  prepareTypingEngine();
  const env = loadEnv(mode, process.cwd(), "");
  const buildId = resolveBuildId(mode !== "production");
  if (mode === "production") {
    // Vite evaluates this config once per environment. Pin the generated
    // timestamp so the client, Worker and /version.json share one build ID
    // even when a build crosses a minute boundary.
    process.env["CARET_BUILD_ID"] = buildId;
  }
  const sentryDsn = env["SENTRY_DSN"] ?? "";
  const sentryOrigin = sentryDsn === "" ? "" : new URL(sentryDsn).origin;
  if (sentryOrigin !== "" && !sentryOrigin.startsWith("https://")) {
    throw new Error("SENTRY_DSN must use HTTPS");
  }
  const deployment = process.env["CARET_DEPLOY_ENV"];
  if (
    deployment !== undefined &&
    deployment !== "production" &&
    deployment !== "staging"
  ) {
    throw new Error("CARET_DEPLOY_ENV must be production or staging");
  }
  return {
    lint: { ...frontendLint },
    publicDir: "static",
    envPrefix: [],
    resolve: {
      dedupe: ["solid-js", "@tanstack/solid-router", "@tanstack/solid-query"],
    },
    ssr: {
      noExternal: ["solid-js", "@tanstack/solid-router", "@solidjs/meta"],
    },
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  // Keep the static entry graph together across lazy route boundaries.
                  { name: "startup", tags: ["$initial"] },
                  // Preferences mount on every route, after the entry has loaded.
                  {
                    name: "platform",
                    test: /[/\\]app[/\\]platform-runtime\.client\.tsx$/,
                  },
                  // Coalesce static typing core modules to cut Slow 4G request fan-out
                  // while preserving lazy result/completion/modal/notice chunks.
                  {
                    name: "typing-core",
                    includeDependenciesRecursively: false,
                    test: (id: string) =>
                      /[/\\]features[/\\]typing[/\\](?:input|lifecycle|state|components[/\\]words|runtime)[/\\]/.test(
                        id,
                      ) &&
                      !/[/\\](?:completion|result|modals)[/\\]/.test(id) &&
                      !id.endsWith("screenshot.ts"),
                  },
                ],
              },
            },
          },
        },
      },
      ssr: {
        build: { minify: true, sourcemap: true },
        optimizeDeps: {
          exclude: [
            "solid-js",
            "solid-js/web",
            "solid-js/store",
            "@tanstack/solid-router",
            "@tanstack/solid-query",
            "@tanstack/solid-router-ssr-query",
            "@solidjs/meta",
          ],
        },
      },
    },
    plugins: [
      workerNodeBuiltins(),
      apiDocs(),
      startWebManifest(),
      startVersionFile(buildId),
      startServiceWorker({
        buildId,
        englishHash: () => languageHash("english"),
      }),
      envConfig({
        isDevelopment: mode !== "production",
        clientVersion: buildId,
        env: {
          BACKEND_URL: "/api",
          AUTH_PROVIDERS: env["AUTH_PROVIDERS"] ?? "google,github",
          TURNSTILE_SITE_KEY: env["TURNSTILE_SITE_KEY"] ?? "",
          SENTRY_DSN: env["SENTRY_DSN"] ?? "",
          DEV_OFFLINE: mode === "offline" ? "true" : "false",
          DEV_TOOLS: env["DEV_TOOLS"] ?? "false",
          DEV_PREFETCH: env["DEV_PREFETCH"] ?? "false",
        },
      }),
      languageHashes({ skip: false }),
      initialTyping(),
      cloudflare({
        configPath:
          deployment === undefined
            ? "wrangler.jsonc"
            : `wrangler.${deployment}.json`,
        config: (config) => ({
          ...(mode === "runtime-test"
            ? { main: "__tests__/start/worker-entry.ts" }
            : {}),
          vars: { ...config.vars, VERSION: buildId },
        }),
        viteEnvironment: { name: "ssr" },
        persistState: { path: "../backend/.wrangler/state" },
      }),
      tanstackStart({
        server: {
          build: { inlineCss: true },
          entry:
            mode === "runtime-test"
              ? "../__tests__/start/worker-entry.ts"
              : "worker.ts",
        },
        importProtection: {
          behavior: "error",
          client: {
            specifiers: [/^@caret\/backend/],
            // User file lists replace Start's defaults; keep `.server` denied.
            files: ["**/backend/src/**", "**/*.server.*"],
          },
          // Legacy modules are browser state unless explicitly SSR-safe.
          // Patterns match root-relative paths.
          server: {
            files: [
              "src/ts/**",
              "**/*.client.*",
              ...clientOnlyFeatureFiles,
              ...clientOnlyDataFiles,
            ],
            excludeFiles: ["**/node_modules/**", ...ssrSafeLegacyFiles],
          },
        },
      }),
      solid({ ssr: true }),
      fontStyles(),
      tailwindcss(),
      ...(sentryDsn === ""
        ? []
        : sentryVitePlugin({
            authToken: env["SENTRY_AUTH_TOKEN"],
            org: env["SENTRY_ORG"],
            project: env["SENTRY_PROJECT"],
            release: { name: buildId },
            applicationKey: "caret-frontend",
            telemetry: false,
            sourcemaps: {
              injectDebugIds: (env["SENTRY_AUTH_TOKEN"] ?? "") !== "",
            },
          }).map((plugin) => ({
            ...plugin,
            applyToEnvironment: (environment: { name: string }) =>
              environment.name === "client",
          }))),
      ...(command === "serve" ? await devPlugins(env) : []),
    ],
    define: {
      "import.meta.env.CARET_ENGINE_PROOF": JSON.stringify(
        process.env["CARET_ENGINE_PROOF"] === "true",
      ),
      "import.meta.env.CARET_OFFLINE": JSON.stringify(mode === "offline"),
      // Client and Worker share it; logs and error reports join on this ID.
      "import.meta.env.CARET_BUILD_ID": JSON.stringify(buildId),
      "import.meta.env.CARET_SENTRY_ORIGIN": JSON.stringify(sentryOrigin),
    },
    build: {
      // Start inlines the global stylesheet. Route imports must not fetch it again.
      cssCodeSplit: false,
      outDir: mode === "runtime-test" ? "dist/start-test" : "dist/start",
    },
    server: { port: 3000, strictPort: true },
    clearScreen: false,
  };
});
