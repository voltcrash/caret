import { wasmUrl } from "@caret/typing-engine/asset";
import { createFileRoute } from "@tanstack/solid-router";
import { createIsomorphicFn } from "@tanstack/solid-start";
import { englishHash } from "virtual:english-hash";

import { homeDescription, homeTitle, pageHead } from "../app/seo";
import {
  homeStructuredData,
  structuredDataScript,
} from "../app/structured-data";
import { defaultInitialTyping } from "../features/typing/initial/default";
import { TypingLeaf } from "../features/typing/page";
import { initialTypingSnapshot } from "../server/initial-typing.server";

const initialSnapshot = createIsomorphicFn()
  .server(initialTypingSnapshot)
  .client(async () => {
    const fallback = defaultInitialTyping();
    const { readTypingPreview, selectTypingPreview } =
      await import("../ts/config/typing-preview");
    const cached = readTypingPreview(document.cookie);
    const snapshot = selectTypingPreview(fallback, cached);
    if (snapshot.settings.keymapMode !== "off") {
      const { getLayout } = await import("../ts/utils/json-data");
      const raw =
        snapshot.settings.keymapLayout === "overrideSync"
          ? snapshot.settings.layout
          : snapshot.settings.keymapLayout;
      snapshot.keymapLayout = await getLayout(
        raw === "default" ? "qwerty" : raw,
      );
    }
    return {
      ...snapshot,
      languageHash:
        snapshot.settings.language === "english" ? englishHash : undefined,
    };
  });

export const Route = createFileRoute("/_app/")({
  loader: async () => initialSnapshot(),
  head: ({ loaderData }) => ({
    ...pageHead(homeTitle, homeDescription, "/"),
    scripts: [structuredDataScript(homeStructuredData())],
    links: [
      ...pageHead(homeTitle, homeDescription, "/").links,
      {
        rel: "preload",
        as: "fetch",
        type: "application/wasm",
        crossorigin: "anonymous",
        href: wasmUrl,
      },
      // Reuse the versioned download when the engine verifies the word list.
      ...(loaderData?.languageHash === undefined
        ? []
        : [
            {
              rel: "preload",
              as: "fetch" as const,
              type: "application/json",
              crossorigin: "anonymous" as const,
              href: `/languages/${loaderData.settings.language}.json?v=${loaderData.languageHash.slice(0, 16)}`,
            },
          ]),
    ],
  }),
  component: Home,
});

function Home() {
  const initial = Route.useLoaderData();
  return <TypingLeaf initial={initial()} />;
}
