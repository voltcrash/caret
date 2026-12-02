import type { SessionState } from "@caret/schemas/auth-session";

import { expect, it, vi } from "vite-plus/test";

const signOutRequest = vi.hoisted(() => vi.fn());
vi.mock("../../../src/ts/session/client.client", () => ({
  getAuthClient: () => ({ signOut: signOutRequest }),
}));

import {
  mountApplication,
  requireApplication,
} from "../../../src/app/application";
import { signOut } from "../../../src/ts/auth-client";
import {
  bindSessionRouterInvalidator,
  deferSessionInvalidation,
} from "../../../src/ts/session/service.client";
import { sessionKey } from "../../../src/ts/session/session";
import { setUserState } from "../../../src/ts/session/state.client";
import {
  createTestApplication,
  releaseTestApplication,
} from "../../__harness__/test-application";

const user = {
  uid: "a",
  email: "a@example.test",
  displayName: "A",
  registered: true,
  providerData: [],
};

it("does not replay a skipped invalidation into a later app", async () => {
  requireApplication().queryClient.setQueryData<SessionState>(sessionKey, {
    user,
    signUpEnabled: false,
  });
  setUserState(user);
  const request = Promise.withResolvers<unknown>();
  signOutRequest.mockReturnValue(request.promise);
  const pending = signOut();
  expect(deferSessionInvalidation(null)).toBe(true);

  // The app unmounts mid sign-out and another mounts in its place.
  releaseTestApplication();
  const next = createTestApplication();
  const release = mountApplication(next.application);
  const invalidate = vi.fn(async () => undefined);
  const unbind = bindSessionRouterInvalidator(invalidate);
  try {
    request.resolve({ data: { success: true }, error: null });
    await pending.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(invalidate).not.toHaveBeenCalled();
  } finally {
    unbind();
    release();
    next.dispose();
  }
});
