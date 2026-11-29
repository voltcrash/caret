import type { QueryClient } from "@tanstack/solid-query";
import { getAuthClient } from "./session/client.client";
export { getAuthClient };
import type { AuthUser } from "./auth-types";
export type { AuthUser, SocialProvider } from "./auth-types";
import { getAuthenticatedUser } from "./session/state.client";
export { getAuthenticatedUser };
import { checkAuthResult } from "./session/result";
export { checkAuthResult };
import {
  isSessionAuthAvailable,
  refreshSessionState,
  setSessionAuthAvailable,
  signOutSession,
} from "./session/service.client";

/** Refresh the canonical session after profile or authentication changes. */
export async function refreshSession(): Promise<AuthUser | null> {
  return await refreshSessionState();
}

export function isAuthAvailable(): boolean {
  return isSessionAuthAvailable();
}

/** The session owner reports availability once the session query settles. */
export function setAuthAvailable(available: boolean): void {
  setSessionAuthAvailable(available);
}

export async function signOut(client?: QueryClient): Promise<void> {
  await signOutSession(client === undefined ? undefined : { queryClient: client });
}

export { requestOAuth } from "./session/popup.client";
