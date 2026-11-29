import { useQuery } from "@tanstack/solid-query";
import { createMemo } from "solid-js";

import { requireApplication } from "../../app/application";
import { accountQueryCache } from "../../app/query-cache.client";
import { createAppSignal } from "../../app/state";
import { sessionOptions } from "./session";
import { sessionMatchesActor } from "./settled.client";

/** Registered actor whose initial account load (snapshot, collections, server preferences) finished. */
const [getLoadedAccount, setLoadedAccount] = createAppSignal<string | null>(
  null,
);
export { setLoadedAccount };

/**
 * Undefined until the session and, for a registered actor, its initial
 * account load settle; then whether a registered account is signed in.
 * Session refetches that keep the same actor do not change the value.
 */
export function useAccountSettled(
  enabled: () => boolean = () => true,
): () => boolean | undefined {
  const account = requireApplication().accountData;
  const cache = accountQueryCache();
  const session = useQuery(() => ({ ...sessionOptions(), enabled: enabled() }));
  return createMemo(() => {
    if (!sessionMatchesActor(account.actor(), session, enabled())) {
      return undefined;
    }
    const user = session.data?.user;
    if (user?.registered !== true) return false;
    if (!cache.ready()) return undefined;
    return getLoadedAccount() === user.uid ? true : undefined;
  });
}
