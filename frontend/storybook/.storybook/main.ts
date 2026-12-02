import { defineMain } from "storybook-solidjs-vite";
import tailwindcss from "@tailwindcss/vite";
import { fontStyles } from "../../vite-plugins/font-styles";
import { fileURLToPath } from "node:url";
import { operationTransport } from "../../vite-plugins/operation-transport";
import type { Plugin } from "vite";
import solid from "vite-plugin-solid";

function stubVirtualEnvConfig(): Plugin {
  const id = "virtual:env-config";
  const resolved = `\0${id}`;
  return {
    name: "stub-virtual-env-config",
    resolveId(source) {
      if (source === id) return resolved;
    },
    load(loadId) {
      if (loadId === resolved) {
        return `export const envConfig = ${JSON.stringify({
          isDevelopment: true,
          backendUrl: "http://localhost:5005",
          clientVersion: "storybook",
          turnstileSiteKey: "",
          quickLoginEmail: undefined,
          quickLoginPassword: undefined,
        })};`;
      }
    },
  };
}

function stubVirtualLanguageHashes(): Plugin {
  const id = "virtual:language-hashes";
  const resolved = `\0${id}`;
  const englishId = "virtual:english-hash";
  const resolvedEnglish = `\0${englishId}`;
  return {
    name: "stub-virtual-language-hashes",
    resolveId(source) {
      if (source === id) return resolved;
      if (source === englishId) return resolvedEnglish;
    },
    load(loadId) {
      if (loadId === resolved) {
        return `export const languageHashes = {}; export const englishHash = undefined;`;
      }
      if (loadId === resolvedEnglish) {
        return `export const englishHash = undefined;`;
      }
    },
  };
}

export default defineMain({
  staticDirs: ["../../static"],
  framework: {
    name: "storybook-solidjs-vite",
    options: {
      // docgen: {
      // Enabled by default, but you can configure or disable it:
      //  see https://github.com/styleguidist/react-docgen-typescript#options
      // },
    },
  },
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y"],
  stories: [
    "../stories/**/*.mdx",
    "../stories/**/*.stories.@(js|jsx|mjs|ts|tsx)",
  ],
  viteFinal(config) {
    config.plugins ??= [];
    // The Storybook 11 Solid adapter no longer adds the Solid compiler itself.
    config.plugins.push(solid());
    config.plugins.push({
      name: "storybook-server-functions",
      enforce: "pre",
      resolveId(source) {
        if (source === "@tanstack/solid-start") {
          return fileURLToPath(new URL("./start-client.ts", import.meta.url));
        }
        if (
          /(?:^|\/)functions\/(session|signup|profile|leaderboards|account)$/.test(
            source,
          )
        ) {
          return fileURLToPath(new URL("./functions.ts", import.meta.url));
        }
        return null;
      },
    });
    // Stories run without a Start server; never bundle server functions.
    config.plugins.push(
      operationTransport(
        fileURLToPath(new URL("./operations.ts", import.meta.url)),
      ),
    );
    config.plugins.push(fontStyles());
    config.plugins.push(tailwindcss());
    config.plugins.push(stubVirtualEnvConfig());
    config.plugins.push(stubVirtualLanguageHashes());
    return config;
  },
});
