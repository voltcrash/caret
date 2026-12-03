export type { AuthUser, SocialProvider } from "./auth-types";
import { getAuthenticatedUser } from "./session/state.client";
export { getAuthenticatedUser };
import {
  isSessionAuthAvailable,
  setSessionAuthAvailable,
  signOutSession,
} from "./session/service.client";

export function isAuthAvailable(): boolean {
  return isSessionAuthAvailable();
}

/** The session owner reports availability once the session query settles. */
export function setAuthAvailable(available: boolean): void {
  setSessionAuthAvailable(available);
}

export async function signOut(options?: { force?: boolean }): Promise<void> {
  await signOutSession(options);
}
