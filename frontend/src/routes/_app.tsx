import { createFileRoute, Outlet } from "@tanstack/solid-router";
import { createIsomorphicFn } from "@tanstack/solid-start";

import { AppLayout } from "../app/layout";
import { hasSessionCookie } from "../server/session-hint.server";

const readSessionCookieHint = createIsomorphicFn()
  .server(() => hasSessionCookie())
  .client(() => false);

export const Route = createFileRoute("/_app")({
  loader: () => ({ hasSessionCookie: readSessionCookieHint() }),
  component: Layout,
});

function Layout() {
  const data = Route.useLoaderData();
  return (
    <AppLayout hasSessionCookie={data().hasSessionCookie}>
      <Outlet />
    </AppLayout>
  );
}
