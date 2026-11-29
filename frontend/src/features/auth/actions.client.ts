import type { QueryClient } from "@tanstack/solid-query";
import type { UiSession } from "@caret/schemas/auth-session";
import { getAuthClient } from "../../ts/session/client.client";
import { checkAuthResult } from "../../ts/session/result";
import {
  cancelPendingSignUp,
  linkAuthProviderSession,
  loginWithProvider,
  reauthenticateSession,
  refreshSessionState,
  refreshSessionUnlocked,
  runExclusiveSessionAction,
  signOutSession,
  unlinkAuthProviderSession,
} from "../../ts/session/service.client";
import { completeSignUp } from "../../functions/signup";

type Provider = "google" | "github";
export type AuthActions = {
  refresh: () => Promise<UiSession | null>;
  login: (provider: Provider) => Promise<void>;
  logout: () => Promise<void>;
  reauthenticate: (provider: Provider) => Promise<void>;
  complete: (name: string, captcha: string) => Promise<void>;
  cancel: () => Promise<void>;
  link: (provider: Provider) => Promise<void>;
  unlink: (provider: Provider) => Promise<void>;
};
/** Component-owned actions share Start's canonical session service and mutex. */
export const createAuthActions = (
  queryClient: QueryClient,
  invalidateRoutes: () => Promise<unknown>,
): AuthActions => {
  const options = { queryClient, invalidateRoutes };
  return {
    refresh: async () => await refreshSessionState(options),
    logout: async () => await signOutSession(options),
    login: async (provider) => {
      await loginWithProvider(provider, options);
    },
    reauthenticate: async (provider) => {
      await reauthenticateSession(provider, options);
    },
    complete: async (name: string, captcha: string): Promise<void> => {
      await runExclusiveSessionAction(async () => {
        try {
          await completeSignUp({ data: { name, captcha } });
        } catch (error) {
          if (
            error instanceof Error &&
            error.message.includes("Account already registered")
          ) {
            await refreshSessionUnlocked(options);
            return;
          }
          throw error;
        }
        checkAuthResult(await getAuthClient().updateUser({ name }));
        await refreshSessionUnlocked(options);
      });
    },
    cancel: async () => await cancelPendingSignUp(options),
    link: async (provider) => {
      await linkAuthProviderSession(provider, options);
    },
    unlink: async (provider) => {
      await unlinkAuthProviderSession(provider, options);
    },
  };
};
