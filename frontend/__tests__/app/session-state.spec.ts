import { describe, expect, it } from "vite-plus/test";
import {
  getAuthenticatedUser,
  setUserState,
} from "../../src/ts/session/state.client";
import { getUserId, isAuthenticated } from "../../src/ts/states/core";

describe("session state actor guard", () => {
  it("does not activate account actor for unregistered OAuth sessions", () => {
    setUserState({
      uid: "pending-user",
      email: "pending@example.com",
      displayName: "Pending",
      registered: false,
      providerData: [{ providerId: "github", email: "pending@example.com" }],
    });

    expect(getAuthenticatedUser()?.uid).toBe("pending-user");
    expect(getUserId()).toBeNull();
    expect(isAuthenticated()).toBe(false);
  });

  it("activates account actor for registered sessions", () => {
    setUserState({
      uid: "registered-user",
      email: "registered@example.com",
      displayName: "Registered",
      registered: true,
      providerData: [{ providerId: "github", email: "registered@example.com" }],
    });

    expect(getAuthenticatedUser()?.uid).toBe("registered-user");
    expect(getUserId()).toBe("registered-user");
    expect(isAuthenticated()).toBe(true);
  });
});
