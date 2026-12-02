import type { QueryClient } from "@tanstack/solid-query";
import type { SessionState, UiSession } from "@caret/schemas/auth-session";
import { onCleanup } from "solid-js";

import { captureAccount } from "../../app/account-scope";
import { captureApplication, createAppOwned } from "../../app/application";
import { createBinding } from "../../app/binding";
import { getQueryClient } from "../../data/queries";
import type { SocialProvider } from "../auth-types";
import { getAuthClient } from "./client.client";
import { requestOAuth } from "./popup.client";
import { checkAuthResult } from "./result";
import { sessionKey, sessionOptions } from "./session";
import { setUserState } from "./state.client";

const sessionServiceState = createAppOwned(() => {
  // `revision` lets a forced sign-out or unmount invalidate an in-flight refresh.
  // `invalidating` counts session mutations that will invalidate routes
  // themselves. `skipped` is the latest identity AuthRuntime left to them and
  // `covered` the identity their last route invalidation loaded.
  const state = {
    busy: false,
    revision: 0,
    available: false,
    invalidating: 0,
    skipped: undefined as string | undefined,
    covered: undefined as string | undefined,
  };
  onCleanup(() => {
    state.revision++;
  });
  return state;
});

const routerInvalidator = createBinding<() => Promise<unknown>>();
export const bindSessionRouterInvalidator = routerInvalidator.bind;

type SessionIdentity = Pick<UiSession, "uid" | "email"> | null;
const identityKey = (user: SessionIdentity): string =>
  user === null ? "" : `${user.uid}\n${user.email}`;

async function invalidateRouter(
  override?: () => Promise<unknown>,
  covers?: SessionIdentity,
): Promise<void> {
  const state = covers === undefined ? undefined : sessionServiceState();
  const invalidate = override ?? routerInvalidator.get();
  if (invalidate !== undefined) await invalidate();
  // Only a completed invalidation covers the identity; a failed one leaves
  // a skipped change to be replayed.
  if (state !== undefined && covers !== undefined) {
    state.covered = identityKey(covers);
  }
}

/**
 * AuthRuntime reports an observed actor change. While a session mutation is
 * pending it owns the route invalidation, so this returns true and records the
 * change; the mutation replays it if it ends without loading that identity.
 */
export function deferSessionInvalidation(user: SessionIdentity): boolean {
  const state = sessionServiceState();
  if (state.invalidating === 0) return false;
  state.skipped = identityKey(user);
  return true;
}

async function withOwnedInvalidation<T>(action: () => Promise<T>): Promise<T> {
  const state = sessionServiceState();
  // A replay must not reach the router of an app mounted after this one.
  const { signal } = captureApplication();
  state.invalidating++;
  try {
    return await action();
  } finally {
    state.invalidating--;
    if (state.invalidating === 0) {
      const missed =
        state.skipped !== undefined && state.skipped !== state.covered;
      state.skipped = undefined;
      state.covered = undefined;
      if (missed && !signal.aborted) {
        void invalidateRouter().catch(() => undefined);
      }
    }
  }
}

export function isSessionAuthAvailable(): boolean {
  return sessionServiceState().available;
}

/** The session owner reports availability once the session query settles. */
export function setSessionAuthAvailable(available: boolean): void {
  sessionServiceState().available = available;
}

/** Serialize session mutations across AuthPanel and shared auth helpers. */
export async function runExclusiveSessionAction<T>(
  action: () => Promise<T>,
): Promise<T> {
  const state = sessionServiceState();
  if (state.busy) {
    throw new Error("Another authentication request is in progress");
  }
  state.busy = true;
  try {
    return await action();
  } finally {
    state.busy = false;
  }
}

export type SessionActionOptions = {
  queryClient?: QueryClient;
  invalidateRoutes?: () => Promise<unknown>;
};

export async function refreshSessionUnlocked(
  options: SessionActionOptions = {},
): Promise<UiSession | null> {
  return await withOwnedInvalidation(
    async () => await refreshSessionOwned(options),
  );
}

async function refreshSessionOwned(
  options: SessionActionOptions,
): Promise<UiSession | null> {
  const state = sessionServiceState();
  const revision = ++state.revision;
  // A session refresh may legitimately change the active actor (e.g. guest -> signed-in)
  // via AuthRuntime reacting to the query cache update; scope the lease to the app, not the prior actor.
  const lease = captureApplication();
  const assertCurrent = (): void => {
    lease.assertCurrent();
    if (state.revision !== revision) {
      throw new DOMException("Session changed", "AbortError");
    }
  };
  const client = options.queryClient ?? getQueryClient();
  await client.cancelQueries({ queryKey: sessionKey });
  assertCurrent();
  const session = await client.query({ ...sessionOptions(), staleTime: 0 });
  assertCurrent();
  setUserState(session.user);
  await invalidateRouter(options.invalidateRoutes, session.user);
  return session.user;
}

async function signOutSessionUnlocked(
  options: SessionActionOptions = {},
): Promise<void> {
  await withOwnedInvalidation(async () => await signOutSessionOwned(options));
}

async function signOutSessionOwned(
  options: SessionActionOptions,
): Promise<void> {
  const state = sessionServiceState();
  state.revision++;
  const lease = captureAccount();
  checkAuthResult(
    await getAuthClient().signOut({ fetchOptions: { signal: lease.signal } }),
  );
  if (!lease.isCurrent()) return;
  const client = options.queryClient ?? getQueryClient();
  await client.cancelQueries({ queryKey: sessionKey });
  if (!lease.isCurrent()) return;
  // The session owner must see the guest state before account data is disposed.
  client.setQueryData<SessionState>(sessionKey, (session) =>
    session === undefined ? session : { ...session, user: null },
  );
  setUserState(null);
  await invalidateRouter(options.invalidateRoutes, null);
}

async function reauthenticateSessionUnlocked(
  provider: SocialProvider,
  options: SessionActionOptions & { expectedUid?: string } = {},
): Promise<UiSession> {
  const client = options.queryClient ?? getQueryClient();
  const originalUid =
    options.expectedUid ?? (await client.query(sessionOptions())).user?.uid;
  if (originalUid === undefined) {
    throw new Error("User is not signed in");
  }
  await requestOAuth(provider);
  const current = await refreshSessionUnlocked(options);
  if (current === null || current.uid !== originalUid) {
    await signOutSessionUnlocked(options);
    throw new Error("Reauthenticate with the same account");
  }
  return current;
}

export async function refreshSessionState(
  options: SessionActionOptions = {},
): Promise<UiSession | null> {
  return await runExclusiveSessionAction(
    async () => await refreshSessionUnlocked(options),
  );
}

export async function signOutSession(
  options: SessionActionOptions & { force?: boolean } = {},
): Promise<void> {
  if (options.force === true) {
    await signOutSessionUnlocked(options);
    return;
  }
  await runExclusiveSessionAction(
    async () => await signOutSessionUnlocked(options),
  );
}

export async function loginWithProvider(
  provider: SocialProvider,
  options: SessionActionOptions = {},
): Promise<UiSession | null> {
  return await runExclusiveSessionAction(async () => {
    await requestOAuth(provider);
    return await refreshSessionUnlocked(options);
  });
}

export async function linkAuthProviderSession(
  provider: SocialProvider,
  options: SessionActionOptions = {},
): Promise<UiSession | null> {
  return await runExclusiveSessionAction(async () => {
    await requestOAuth(provider, true);
    return await refreshSessionUnlocked(options);
  });
}

export async function reauthenticateSession(
  provider: SocialProvider,
  options: SessionActionOptions & { expectedUid?: string } = {},
): Promise<UiSession> {
  return await runExclusiveSessionAction(
    async () => await reauthenticateSessionUnlocked(provider, options),
  );
}

export async function unlinkAuthProviderSession(
  provider: SocialProvider,
  options: SessionActionOptions & {
    reauthProvider?: SocialProvider;
    expectedUid?: string;
  } = {},
): Promise<UiSession | null> {
  return await runExclusiveSessionAction(async () => {
    const client = options.queryClient ?? getQueryClient();
    const other =
      options.reauthProvider ??
      (await client.query(sessionOptions())).user?.providerData.find(
        ({ providerId }) => providerId !== provider,
      )?.providerId;
    if (other === undefined) {
      throw new Error("Keep at least one authentication method");
    }
    await reauthenticateSessionUnlocked(other, options);
    const accounts = checkAuthResult(await getAuthClient().listAccounts());
    const account = accounts?.find(({ providerId }) => providerId === provider);
    if (account === undefined) {
      throw new Error("Authentication method not found");
    }
    checkAuthResult(
      await getAuthClient().unlinkAccount({ accountId: account.id }),
    );
    return await refreshSessionUnlocked(options);
  });
}

export async function cancelPendingSignUp(
  options: SessionActionOptions = {},
): Promise<void> {
  await runExclusiveSessionAction(async () => {
    checkAuthResult(
      await getAuthClient().$fetch("/cancel-sign-up", { method: "POST" }),
    );
    await signOutSessionUnlocked(options);
  });
}
