import type { SessionState } from "@caret/schemas/auth-session";

import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const signOutRequest = vi.hoisted(() => vi.fn());
const sessionRequest = vi.hoisted(() => vi.fn());
vi.mock("../../../src/functions/session", () => ({
  getSessionState: sessionRequest,
}));
vi.mock("../../../src/ts/session/client.client", () => ({
  getAuthClient: () => ({ signOut: signOutRequest }),
}));

import { requireApplication } from "../../../src/app/application";
import { signOut } from "../../../src/ts/auth-client";
import {
  bindSessionRouterInvalidator,
  deferSessionInvalidation,
  refreshSessionState as refreshSession,
  signOutSession,
} from "../../../src/ts/session/service.client";
import { sessionKey } from "../../../src/ts/session/session";
import {
  getAuthenticatedUser,
  setUserState,
} from "../../../src/ts/session/state.client";

const user = {
  uid: "a",
  email: "a@example.test",
  displayName: "A",
  registered: true,
  providerData: [],
};

beforeEach(() => {
  signOutRequest.mockReset();
  sessionRequest.mockReset();
  signOutRequest.mockResolvedValue({ data: { success: true }, error: null });
  requireApplication().queryClient.setQueryData<SessionState>(sessionKey, {
    user,
    signUpEnabled: false,
  });
  setUserState(user);
});

it("legacy profile refresh updates the canonical fresh session cache", async () => {
  const updated = { ...user, displayName: "Updated" };
  sessionRequest.mockResolvedValue({ user: updated, signUpEnabled: false });
  await expect(refreshSession()).resolves.toEqual(updated);
  expect(sessionRequest).toHaveBeenCalledOnce();
  expect(requireApplication().queryClient.getQueryData(sessionKey)).toEqual({
    user: updated,
    signUpEnabled: false,
  });
  expect(getAuthenticatedUser()).toEqual(updated);
});
afterEach(() => setUserState(null));

it("clears the canonical session and account together after header sign-out", async () => {
  const lease = requireApplication().accountData.capture();
  await signOut();
  expect(requireApplication().queryClient.getQueryData(sessionKey)).toEqual({
    user: null,
    signUpEnabled: false,
  });
  expect(getAuthenticatedUser()).toBeNull();
  expect(lease.isCurrent()).toBe(false);
});

it("keeps the session and account when the server rejects sign-out", async () => {
  signOutRequest.mockResolvedValue({
    data: null,
    error: { message: "Sign-out unavailable", status: 503 },
  });
  await expect(signOut()).rejects.toThrow("Sign-out unavailable");
  expect(
    requireApplication().queryClient.getQueryData<SessionState>(sessionKey)
      ?.user,
  ).toEqual(user);
  expect(getAuthenticatedUser()).toEqual(user);
});

it("serializes concurrent session mutations and invalidates the bound router", async () => {
  const invalidate = vi.fn(async () => undefined);
  const release = bindSessionRouterInvalidator(invalidate);
  let resolveSignOut!: () => void;
  signOutRequest.mockImplementation(
    async () =>
      await new Promise((resolve) => {
        resolveSignOut = () =>
          resolve({ data: { success: true }, error: null });
      }),
  );
  try {
    const pending = signOut();
    await expect(refreshSession()).rejects.toThrow(
      "Another authentication request is in progress",
    );
    resolveSignOut();
    await pending;
    expect(invalidate).toHaveBeenCalledOnce();
  } finally {
    release();
  }
});

it("allows forced sign-out to supersede an in-flight refresh", async () => {
  let resolveRefresh!: (value: SessionState) => void;
  sessionRequest.mockImplementation(
    async () =>
      await new Promise((resolve) => {
        resolveRefresh = resolve;
      }),
  );
  const pendingRefresh = refreshSession();
  await vi.waitFor(() => expect(sessionRequest).toHaveBeenCalledOnce());
  await signOutSession({ force: true });
  expect(getAuthenticatedUser()).toBeNull();
  resolveRefresh({ user, signUpEnabled: false });
  await expect(pendingRefresh).rejects.toThrow();
  expect(getAuthenticatedUser()).toBeNull();
});

it("completes a guest-to-user refresh even when the actor switches before query resolves", async () => {
  setUserState(null);
  requireApplication().queryClient.setQueryData<SessionState>(sessionKey, {
    user: null,
    signUpEnabled: false,
  });
  sessionRequest.mockImplementation(async () => {
    // Mirrors AuthRuntime reacting to the fresh session before refreshSession resumes.
    setUserState(user);
    return { user, signUpEnabled: false };
  });
  await expect(refreshSession()).resolves.toEqual(user);
  expect(getAuthenticatedUser()).toEqual(user);
});

it("leaves routes to a session mutation that loads the observed actor", async () => {
  const invalidate = vi.fn(async () => {
    // AuthRuntime observes the same change the mutation just wrote.
    expect(deferSessionInvalidation(getAuthenticatedUser())).toBe(true);
  });
  const release = bindSessionRouterInvalidator(invalidate);
  sessionRequest.mockResolvedValue({ user, signUpEnabled: false });
  try {
    await refreshSession();
    await signOut();
    await Promise.resolve();
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(deferSessionInvalidation(null)).toBe(false);
  } finally {
    release();
  }
});

it("replays an invalidation a sign-out skipped before it could reload routes", async () => {
  const invalidate = vi.fn(async () => undefined);
  const release = bindSessionRouterInvalidator(invalidate);
  const request = Promise.withResolvers<unknown>();
  signOutRequest.mockReturnValue(request.promise);
  try {
    const pending = signOut();
    // A focus refetch sees the revoked session while sign-out is in flight.
    expect(deferSessionInvalidation(null)).toBe(true);
    setUserState(null);
    request.resolve({ data: { success: true }, error: null });
    await pending.catch(() => undefined);
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalledOnce());
  } finally {
    release();
  }
});

it("replays a skipped invalidation when the sign-out's own invalidation fails", async () => {
  const invalidate = vi
    .fn<() => Promise<unknown>>()
    .mockImplementationOnce(async () => {
      expect(deferSessionInvalidation(null)).toBe(true);
      throw new Error("loader failed");
    })
    .mockResolvedValue(undefined);
  const release = bindSessionRouterInvalidator(invalidate);
  try {
    await signOut().catch(() => undefined);
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
  } finally {
    release();
  }
});

it("releases invalidation ownership when sign-out fails", async () => {
  signOutRequest.mockRejectedValue(new Error("offline"));
  await expect(signOut()).rejects.toThrow("offline");
  expect(deferSessionInvalidation(null)).toBe(false);
});
