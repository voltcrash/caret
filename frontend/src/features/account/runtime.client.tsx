import { useQuery } from "@tanstack/solid-query";
import { createEffect, createMemo, on, onCleanup } from "solid-js";

import { requireApplication } from "../../app/application";
import { canPrefetch } from "../../app/network.client";
import { accountQueryCache } from "../../app/query-cache.client";
import { loadUser, type AccountLoad } from "../../ts/auth";
import { setAuthAvailable } from "../../ts/auth-client";
import * as Sentry from "../../ts/sentry";
import { setLoadedAccount } from "../../ts/session/account-settled.client";
import { sessionOptions } from "../../ts/session/session";
import { sessionMatchesActor } from "../../ts/session/settled.client";
import { preloadAccount } from "./page";

/**
 * Loads a registered actor's account snapshot, presets, tags, themes,
 * results and server preferences (local → server precedence) once per
 * identity. Unregistered sessions stay in the signup flow. Account state is
 * actor-scoped, so sign-out and account switches drop it automatically.
 */
export function AccountRuntime(): null {
  const account = requireApplication().accountData;
  const cache = accountQueryCache();
  const session = useQuery(() => sessionOptions());
  const matches = (): boolean =>
    sessionMatchesActor(account.actor(), session, true);
  createEffect(
    on(
      () =>
        matches()
          ? session.data?.user?.registered === true
            ? session.data.user.uid
            : null
          : undefined,
      (actor) => {
        if (actor === undefined) return;
        if (actor === null) void cache.clear();
        else void cache.restore();
      },
    ),
  );
  const settled = (): boolean =>
    matches() && (session.data?.user?.registered !== true || cache.ready());
  createEffect(() => {
    if (session.isSuccess) setAuthAvailable(!import.meta.env.CARET_OFFLINE);
  });
  const registered = () => {
    const user = session.data?.user;
    return user?.registered === true ? user : undefined;
  };
  // Waits for the session owner to switch the actor, so the load's lease is current.
  const loadable = createMemo(() => {
    const uid = registered()?.uid;
    return uid !== undefined && settled() ? uid : undefined;
  });
  createEffect(
    on(loadable, (uid) => {
      const user = registered();
      setLoadedAccount(null);
      if (uid === undefined || user === undefined) {
        // Error reports never keep a signed-out or switched-away identity.
        void Sentry.clearUser();
        return;
      }
      const lease = account.capture();
      const retryPending = (): void => {
        void import("../typing/runtime/result/retry")
          .then(async (retry) => {
            if (lease.isCurrent()) await retry.retrySavingResult();
          })
          .catch(() => undefined);
      };
      retryPending();
      window.addEventListener("online", retryPending);
      onCleanup(() => window.removeEventListener("online", retryPending));
      const warm = (): void => {
        if (lease.isCurrent() && canPrefetch()) {
          void preloadAccount().catch(() => undefined);
        }
      };
      if (typeof requestIdleCallback === "function") {
        const idle = requestIdleCallback(warm, { timeout: 2_000 });
        onCleanup(() => cancelIdleCallback(idle));
      } else {
        const idle = setTimeout(warm, 0);
        onCleanup(() => clearTimeout(idle));
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      let wake: (() => void) | undefined;
      let cancelWait: (() => void) | undefined;
      onCleanup(() => {
        clearTimeout(timer);
        if (wake !== undefined) window.removeEventListener("online", wake);
        cancelWait?.();
      });
      // Back online or after the delay, whichever comes first.
      const retryAfter = async (delay: number): Promise<void> =>
        new Promise((resolve) => {
          cancelWait = resolve;
          wake = () => {
            clearTimeout(timer);
            window.removeEventListener("online", wake as () => void);
            wake = undefined;
            cancelWait = undefined;
            resolve();
          };
          timer = setTimeout(wake, delay);
          window.addEventListener("online", wake);
        });
      void (async () => {
        let result: AccountLoad = await loadUser(user);
        // Settlement releases the UI even when account data is unavailable.
        if (lease.isCurrent()) setLoadedAccount(uid);
        for (const delay of retryDelaysMs) {
          if (result !== "unavailable" || !lease.isCurrent()) return;
          await retryAfter(delay);
          if (!lease.isCurrent()) return;
          result = await loadUser(user, { notifyOnFailure: false });
        }
      })();
    }),
  );
  return null;
}

/** Bounded retries for transient account-load failures; no reload loop. */
const retryDelaysMs = [5_000, 15_000, 45_000];
