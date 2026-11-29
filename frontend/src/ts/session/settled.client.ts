import type { SessionState } from "@caret/schemas/auth-session";
import { useQuery, type UseQueryResult } from "@tanstack/solid-query";

import { requireApplication } from "../../app/application";
import { accountQueryCache } from "../../app/query-cache.client";
import { sessionOptions } from "./session";

export function sessionMatchesActor(
  actor: string | null,
  session: Pick<UseQueryResult<SessionState>, "isSuccess" | "data">,
  enabled: boolean,
): boolean {
  // Never read session.data before isSuccess: Solid Query triggers <Suspense> on pending .data reads.
  if (!enabled || !session.isSuccess) return false;
  const user = session.data?.user;
  return actor === (user?.registered === true ? user.uid : null);
}

/**
 * Pure read-only check: true once the app's account owner reflects the server
 * session and its disk cache has restored (or storage is unavailable).
 * AccountRuntime owns triggering cache restore/clear on actor changes.
 */
export function useSessionSettled(
  enabled: () => boolean = () => true,
): () => boolean {
  const account = requireApplication().accountData;
  const session = useQuery(() => ({ ...sessionOptions(), enabled: enabled() }));
  const cache = accountQueryCache();
  return () =>
    sessionMatchesActor(account.actor(), session, enabled()) &&
    (session.data?.user?.registered !== true || cache.ready());
}
