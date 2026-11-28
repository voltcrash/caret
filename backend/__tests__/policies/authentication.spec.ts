import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
} from "vite-plus/test";
import * as AuthUtils from "../../src/utils/auth";
import { authenticate as authenticatePolicy } from "../../src/policies/authentication";
import type { Actor } from "../../src/services/context";
import { AuthenticatedSession } from "../../src/utils/auth";
import ApiError from "../../src/utils/error";
import * as Misc from "../../src/utils/misc";
import { RequestAuthenticationOptions } from "@caret/contracts/util/api";
import { enableApiErrorExpects } from "../__testData__/api-error";

enableApiErrorExpects();
const mockDecodedToken: AuthenticatedSession = {
  uid: "123456789",
  email: "newuser@mail.com",
  createdAt: new Date(0),
};

vi.spyOn(AuthUtils, "verifySession").mockResolvedValue(mockDecodedToken);

const isDevModeMock = vi.spyOn(Misc, "isDevEnvironment");
type TestRequest = {
  path: string;
  headers: Record<string, string | undefined>;
};
let mockRequest: TestRequest;
let nextFunction: ReturnType<typeof vi.fn<(error?: unknown) => unknown>>;

describe("policies/authentication", () => {
  beforeEach(() => {
    isDevModeMock.mockReturnValue(true);

    mockRequest = {
      path: "/api/v1",
      headers: {
        authorization: "Bearer 123456789",
      },
    };
    nextFunction = vi.fn((error) => {
      if (error instanceof Error) {
        throw error;
      }
      return "Next function called";
    });
  });

  afterEach(() => {
    isDevModeMock.mockClear();
  });

  describe("authenticate", () => {
    it.each([false, true])(
      "rejects retired API keys with dev mode %s",
      async (development) => {
        isDevModeMock.mockReturnValue(development);
        const verify = vi.spyOn(AuthUtils, "verifySession").mockClear();
        for (const options of [
          {},
          { isPublic: true },
          { isPublicOnDev: true },
        ]) {
          await expect(
            authenticate(
              {
                headers: {
                  authorization: "ApeKey retired-key",
                  cookie: "caret.session_token=valid-session",
                },
              },
              options,
            ),
          ).rejects.toMatchObject({ status: 401 });
        }
        expect(verify).not.toHaveBeenCalled();
      },
    );
    it("should fail if token is not fresh", async () => {
      //GIVEN
      Date.now = vi.fn(() => 60001);
      const expectedError = new ApiError(
        401,
        "Unauthorized\nStack: This endpoint requires a fresh token",
      );

      //WHEN
      await expect(async () =>
        authenticate({}, { requireFreshToken: true }),
      ).rejects.toMatchApiError(expectedError);

      //THEN

      expect(nextFunction).toHaveBeenLastCalledWith(
        expect.toMatchApiError(expectedError),
      );
    });
    it("should allow the request if token is fresh", async () => {
      //GIVEN
      Date.now = vi.fn(() => 10000);

      //WHEN
      const result = await authenticate({}, { requireFreshToken: true });

      //THEN
      const decodedToken = result.decodedToken;
      expect(decodedToken?.type).toBe("Bearer");
      expect(decodedToken?.email).toBe(mockDecodedToken.email);
      expect(decodedToken?.uid).toBe(mockDecodedToken.uid);
      expect(nextFunction).toHaveBeenCalledOnce();
    });

    it("should allow the request with authentation on public endpoint", async () => {
      //WHEN
      const result = await authenticate({}, { isPublic: true });

      //THEN
      const decodedToken = result.decodedToken;
      expect(decodedToken?.type).toBe("Bearer");
      expect(decodedToken?.email).toBe(mockDecodedToken.email);
      expect(decodedToken?.uid).toBe(mockDecodedToken.uid);
      expect(nextFunction).toHaveBeenCalledTimes(1);
    });
    it("authenticates browser session cookies", async () => {
      const result = await authenticate(
        { headers: { cookie: "caret.session_token=signed-token" } },
        {},
      );
      expect(result.decodedToken).toMatchObject({
        type: "Session",
        uid: mockDecodedToken.uid,
      });
    });
    it("ignores unrelated cookies on public endpoints", async () => {
      const result = await authenticate(
        { headers: { cookie: "theme=dark" } },
        { isPublic: true },
      );
      expect(result.decodedToken?.type).toBe("None");
    });
    it("falls back to guest on public endpoints when a session cookie is expired or revoked", async () => {
      vi.spyOn(AuthUtils, "verifySession").mockRejectedValueOnce(
        new ApiError(401, "Session expired or revoked - please login again"),
      );
      const result = await authenticate(
        { headers: { cookie: "caret.session_token=expired-session" } },
        { isPublic: true },
      );
      expect(result.decodedToken).toEqual({ type: "None", uid: "", email: "" });
    });
    it("skips session cookie lookup entirely when ignoreCookie is set on public endpoints", async () => {
      const verify = vi.spyOn(AuthUtils, "verifySession").mockClear();
      const actor = await authenticatePolicy({
        headers: new Headers({ cookie: "caret.session_token=valid-session" }),
        options: { isPublic: true },
        endpoint: "configuration.get",
        ignoreCookie: true,
      });
      expect(actor).toEqual({ type: "None", uid: "", email: "" });
      expect(verify).not.toHaveBeenCalled();
    });
    it("rejects stale sessions on sensitive cookie endpoints", async () => {
      vi.spyOn(AuthUtils, "verifySession").mockResolvedValueOnce({
        ...mockDecodedToken,
        createdAt: new Date(Date.now() - 120000),
      });
      await expect(
        authenticate(
          { headers: { cookie: "caret.session_token=stale" } },
          { requireFreshToken: true },
        ),
      ).rejects.toThrow("This endpoint requires a fresh token");
    });
    it("should allow the request without authentication on public endpoint", async () => {
      //WHEN
      const result = await authenticate({ headers: {} }, { isPublic: true });

      //THEN
      const decodedToken = result.decodedToken;
      expect(decodedToken?.type).toBe("None");
      expect(decodedToken?.email).toBe("");
      expect(decodedToken?.uid).toBe("");
      expect(nextFunction).toHaveBeenCalledTimes(1);
    });

    it("should allow request with Uid on dev", async () => {
      //WHEN
      const result = await authenticate({
        headers: { authorization: "Uid 123" },
      });

      //THEN
      const decodedToken = result.decodedToken;
      expect(decodedToken?.type).toBe("Bearer");
      expect(decodedToken?.email).toBe("");
      expect(decodedToken?.uid).toBe("123");
      expect(nextFunction).toHaveBeenCalledTimes(1);
    });
    it("should allow request with Uid and email on dev", async () => {
      const result = await authenticate({
        headers: { authorization: "Uid 123|test@example.com" },
      });

      //THEN
      const decodedToken = result.decodedToken;
      expect(decodedToken?.type).toBe("Bearer");
      expect(decodedToken?.email).toBe("test@example.com");
      expect(decodedToken?.uid).toBe("123");
      expect(nextFunction).toHaveBeenCalledTimes(1);
    });
    it("should fail request with Uid on non-dev", async () => {
      //GIVEN
      isDevModeMock.mockReturnValue(false);

      //WHEN / THEN
      await expect(async () =>
        authenticate({ headers: { authorization: "Uid 123" } }),
      ).rejects.toMatchApiError(
        new ApiError(401, "Bearer type uid is not supported"),
      );
    });
    it("should fail without authentication", async () => {
      await expect(async () => authenticate({ headers: {} })).rejects.toThrow(
        "Unauthorized\nStack: endpoint: /api/v1 no authorization header found",
      );

      //THEH
    });
    it("should fail with empty authentication", async () => {
      await expect(async () =>
        authenticate({ headers: { authorization: "" } }),
      ).rejects.toThrow(
        "Unauthorized\nStack: endpoint: /api/v1 no authorization header found",
      );

      //THEH
    });
    it("should fail with missing authentication token", async () => {
      await expect(async () =>
        authenticate({ headers: { authorization: "Bearer" } }),
      ).rejects.toThrow(
        "Missing authentication token\nStack: authenticateWithAuthHeader",
      );

      //THEH
    });
    it("should fail with unknown authentication scheme", async () => {
      await expect(async () =>
        authenticate({ headers: { authorization: "unknown format" } }),
      ).rejects.toThrow(
        'Unknown authentication scheme\nStack: The authentication scheme "unknown" is not implemented',
      );

      //THEH
    });

    it("should allow the request with authentation on dev public endpoint", async () => {
      //WHEN
      const result = await authenticate({}, { isPublicOnDev: true });

      //THEN
      const decodedToken = result.decodedToken;
      expect(decodedToken?.type).toBe("Bearer");
      expect(decodedToken?.email).toBe(mockDecodedToken.email);
      expect(decodedToken?.uid).toBe(mockDecodedToken.uid);
      expect(nextFunction).toHaveBeenCalledTimes(1);
    });
    it("should allow the request without authentication on dev public endpoint", async () => {
      //WHEN
      const result = await authenticate(
        { headers: {} },
        { isPublicOnDev: true },
      );

      //THEN
      const decodedToken = result.decodedToken;
      expect(decodedToken?.type).toBe("None");
      expect(decodedToken?.email).toBe("");
      expect(decodedToken?.uid).toBe("");
      expect(nextFunction).toHaveBeenCalledTimes(1);
    });

    it("should allow the request with authentation on dev public endpoint in production", async () => {
      //WHEN
      isDevModeMock.mockReturnValue(false);
      const result = await authenticate({}, { isPublicOnDev: true });

      //THEN
      const decodedToken = result.decodedToken;
      expect(decodedToken?.type).toBe("Bearer");
      expect(decodedToken?.email).toBe(mockDecodedToken.email);
      expect(decodedToken?.uid).toBe(mockDecodedToken.uid);
      expect(nextFunction).toHaveBeenCalledTimes(1);
    });
    it("should fail without authentication on dev public endpoint in production", async () => {
      //WHEN
      isDevModeMock.mockReturnValue(false);

      //THEN
      await expect(async () =>
        authenticate({ headers: {} }, { isPublicOnDev: true }),
      ).rejects.toThrow("Unauthorized");
    });
  });
});

/** Calls the policy every transport runs; `nextFunction` records the outcome. */
async function authenticate(
  request: Partial<TestRequest>,
  authenticationOptions?: RequestAuthenticationOptions,
): Promise<{ decodedToken: Actor }> {
  const merged = { ...mockRequest, ...request };
  const headers = new Headers();
  for (const [key, value] of Object.entries(merged.headers)) {
    if (value !== undefined) headers.set(key, value);
  }
  try {
    const decodedToken = await authenticatePolicy({
      headers,
      options: authenticationOptions,
      endpoint: merged.path,
    });
    nextFunction();
    return { decodedToken };
  } catch (error) {
    nextFunction(error);
    throw error;
  }
}
