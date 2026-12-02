import type { QueryClient } from "@tanstack/solid-query";

import {
  Outlet,
  createRootRouteWithContext,
  redirect,
} from "@tanstack/solid-router";

import { canonicalHref } from "../app/aliases";
import "../app/app.css";
import { BrowserRuntime } from "../app/browser-runtime";
import { Document } from "../app/document";
import { AppLayout } from "../app/layout";
import { AppProviders } from "../app/providers";
import { publicEnv } from "../app/public-env";
import { homeDescription } from "../app/seo";
import { themeColor } from "../app/site-identity";
import { AppError } from "../components/app-error";
import { NotFoundPage } from "../features/not-found/page";

// Pages with the standalone header, which shows Lexend text at every width.
const standalonePages = new Set<string>([
  "/oauth-callback.html",
  "/privacy-policy.html",
]);
const socialImage = `${publicEnv.origin}/images/og/caret.png`;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    beforeLoad: ({ location }) => {
      const href = canonicalHref(location);
      if (href !== undefined) {
        // oxlint-disable-next-line typescript/only-throw-error -- Router consumes this redirect.
        throw redirect({ href, statusCode: 301 });
      }
    },
    head: ({ matches }) => ({
      meta: [
        { charset: "utf-8" },
        {
          name: "viewport",
          content:
            "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
        },
        {
          title: matches.some(
            (match) => match.status === "notFound" || match._notFound === true,
          )
            ? "404 | Caret"
            : "Caret",
        },
        {
          name: "description",
          content: homeDescription,
        },
        {
          name: "robots",
          content: matches.some(
            (match) => match.status === "notFound" || match._notFound === true,
          )
            ? "noindex,follow"
            : "index,follow,max-image-preview:large",
        },
        { name: "format-detection", content: "telephone=no" },
        { name: "theme-color", content: themeColor },
        { name: "author", content: "Caret contributors" },
        { name: "mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-title", content: "Caret" },
        {
          name: "apple-mobile-web-app-status-bar-style",
          content: "black-translucent",
        },
        { name: "twitter:card", content: "summary_large_image" },
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: "Caret" },
        { property: "og:image", content: socialImage },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        {
          property: "og:image:alt",
          content: "Caret — free typing test and online typing practice",
        },
        { name: "twitter:image", content: socialImage },
        {
          name: "twitter:image:alt",
          content: "Caret — free typing test and online typing practice",
        },
        { name: "darkreader-lock", content: "" },
      ],
      links: [
        {
          rel: "icon",
          type: "image/svg+xml",
          href: "/images/favicon/caret.svg",
        },
        {
          rel: "apple-touch-icon",
          sizes: "180x180",
          href: "/images/icons/caret-180.png",
        },
        { rel: "manifest", href: "/manifest.json" },
        {
          rel: "preload",
          href: "/webfonts/RobotoMono-Regular.woff2",
          as: "font" as const,
          type: "font/woff2",
          crossorigin: "anonymous" as const,
        },
        {
          rel: "preload",
          href: "/webfonts/LexendDeca-Regular.woff2",
          as: "font" as const,
          type: "font/woff2",
          crossorigin: "anonymous" as const,
          fetchPriority: "low" as const,
          // The app logo shows Lexend text only from the `sm` breakpoint;
          // standalone pages show it at every width.
          ...(matches.some((match) => standalonePages.has(match.routeId))
            ? {}
            : { media: "(min-width: 721px)" }),
        },
      ],
    }),
    shellComponent: Document,
    component: Root,
    notFoundComponent: () => (
      <AppLayout>
        <NotFoundPage />
      </AppLayout>
    ),
    errorComponent: AppError,
  },
);

function Root() {
  const context = Route.useRouteContext();
  return (
    <AppProviders queryClient={context().queryClient}>
      <BrowserRuntime />
      <Outlet />
    </AppProviders>
  );
}
