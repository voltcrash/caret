import { createAppOwned } from "../app/application";
import { appObject } from "../app/state";
import { onCleanup } from "solid-js";
import { captureAccount } from "../app/account-scope";
import { envConfig } from "virtual:env-config";

const sentryState = createAppOwned(() => {
  const value = {
    debug: false,
    activated: false,
    generation: 0,
    client: undefined as
      | ReturnType<typeof import("./sentry-sdk").init>
      | undefined,
  };
  onCleanup(() => {
    value.generation++;
    value.activated = false;
    void value.client?.close(2000);
  });
  return value;
});
const state = appObject(sentryState);

async function getSentry(): Promise<typeof import("./sentry-sdk")> {
  return await import("./sentry-sdk");
}

export async function activateSentry(): Promise<void> {
  const state = sentryState();
  const dsn = envConfig.sentryDsn;
  if (dsn === undefined || dsn === "") return;
  if (state.activated) {
    console.warn("Sentry already state.activated");
    return;
  }
  state.activated = true;
  console.log("Activating Sentry");

  const current = state.generation;
  const Sentry = await getSentry().catch((error: unknown) => {
    if (current === state.generation) state.activated = false;
    throw error;
  });
  if (current !== state.generation) return;
  state.client = Sentry.init({
    release: envConfig.clientVersion,
    dsn,
    // Preserve sendDefaultPii: false; Sentry 11 otherwise collects more data.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
        response: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
      },
      httpBodies: [],
      urlQueryParams: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
      frameContextLines: 7,
    },
    environment: envConfig.isDevelopment ? "development" : "production",
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.thirdPartyErrorFilterIntegration({
        filterKeys: ["caret-frontend"],
        behaviour: "drop-error-if-contains-third-party-frames",
      }),
    ],
    tracesSampleRate: 0.25,
    tracePropagationTargets: [
      new URL(envConfig.backendUrl, window.location.origin).href,
    ],
    ignoreErrors: [
      // Firefox add-on accessing a removed DOM node.
      "TypeError: can't access dead object",
      // External DOM mutations (browser extensions, built-in page translation).
      "NotFoundError: Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.",
      "NotFoundError: Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.",
      "Error: There is no clipping info for given tab",
      "Non-Error promise rejection captured",
      "Object captured as promise rejection",
    ],
    beforeSend(event) {
      if (envConfig.isDevelopment) {
        console.debug(
          "Sentry beforeSend, not sending in development mode",
          event,
        );
        return null;
      } else {
        if (state.debug) {
          console.debug("Sentry beforeSend", event);
        }
      }

      return event;
    },
    beforeBreadcrumb(breadcrumb, _hint) {
      if (breadcrumb.category === "console" && breadcrumb.level === "debug") {
        return null;
      }
      return breadcrumb;
    },
  });
}

export async function setUser(uid: string, name: string): Promise<void> {
  const state = sentryState();
  if (!state.activated) return;
  const lease = captureAccount();
  const Sentry = await getSentry();
  if (!lease.isCurrent() || !state.activated) return;
  Sentry.setUser({
    id: uid,
    username: name,
  });
}

export async function clearUser(): Promise<void> {
  const state = sentryState();
  if (!state.activated) return;
  const lease = captureAccount();
  const Sentry = await getSentry();
  if (!lease.isCurrent() || !state.activated) return;
  Sentry.setUser(null);
}

export async function captureException(error: Error): Promise<void> {
  const state = sentryState();
  if (!state.activated) return;
  const Sentry = await getSentry();
  if (!state.activated) return;
  Sentry.captureException(error);
}

export function toggleDebug(): void {
  state.debug = !state.debug;
  console.debug("Sentry state.debug mode:", state.debug);
}

export function disposeSentry(): void {
  state.generation++;
  state.activated = false;
  const previous = state.client;
  state.client = undefined;
  void previous?.close(2000);
}
