import ApiError from "../utils/error";
import { envValue } from "../runtime/env";
import { cancelRegistration } from "../dal/user/account";
import { getAuth } from "../init/auth";
import { getFrontendUrl } from "../utils/misc";
import { enforceAuthLimit } from "../policies/rate-limit";

const SESSION_COOKIE = /(?:^|[;,])\s*(?:__Secure-)?caret[.-]session_token\s*=/;

async function dispatchAuthRequest(
  incoming: Request,
  ip: string,
): Promise<Response> {
  const request = new Request(incoming);
  const auth = getAuth();
  const base = new URL(
    envValue("BETTER_AUTH_URL") ?? "http://localhost:5005/auth",
  );
  const basePath = base.pathname.replace(/\/$/, "");
  const pathname = new URL(request.url).pathname;
  const suffix =
    pathname === basePath || pathname.startsWith(`${basePath}/`)
      ? pathname.slice(basePath.length)
      : pathname;
  const path = `/auth${suffix}`;
  await enforceAuthLimit(path, ip);
  // Resolve through the API's proxy policy; never trust this caller-supplied header.
  request.headers.set("x-caret-auth-ip", ip);
  // Dashboard server requests use the plugin's signed JWT, rather than cookies.
  const dashboardRequest =
    path.startsWith("/auth/dash/") &&
    request.headers.get("authorization")?.startsWith("Bearer ") === true &&
    !request.headers.has("cookie");
  // Unrelated cookies (e.g. the typing preview) carry no session to look up.
  // Match the session cookie by name only; Better Auth parses its value
  // (duplicates included). Its bearer plugin matches the scheme
  // case-insensitively.
  const hasSessionCredentials =
    SESSION_COOKIE.test(request.headers.get("cookie") ?? "") ||
    /^bearer /i.test(request.headers.get("authorization") ?? "");
  // Use Better Auth's bearer/cookie validation, with no cached identity or refresh.
  // Dashboard JWTs are independently authenticated by the dashboard plugin.
  const session =
    dashboardRequest || !hasSessionCredentials
      ? null
      : await auth.api.getSession({
          headers: request.headers,
          query: { disableCookieCache: true, disableRefresh: true },
        });
  const noBrowserContext =
    !request.headers.has("origin") &&
    !request.headers.has("cookie") &&
    !request.headers.has("sec-fetch-site");
  const nativeBearerRequest =
    noBrowserContext &&
    !dashboardRequest &&
    request.headers.get("authorization")?.startsWith("Bearer ") === true &&
    session !== null;
  if (
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    !dashboardRequest &&
    !nativeBearerRequest
  ) {
    const origin = request.headers.get("origin");
    if (origin !== new URL(getFrontendUrl()).origin) {
      return Response.json({ message: "Untrusted origin" }, { status: 403 });
    }
  }
  // Reject untrusted writes before revoking disabled sessions.
  if (
    session !== null &&
    "disabled" in session.user &&
    session.user.disabled === true
  ) {
    await (
      await auth.$context
    ).internalAdapter.deleteUserSessions(session.user.id);
    if (path !== "/auth/sign-out") {
      return Response.json({ message: "Account disabled" }, { status: 403 });
    }
  }
  if (path === "/auth/cancel-sign-up" && request.method === "POST") {
    if (session === null) {
      throw new ApiError(
        401,
        "Session expired or revoked - please login again",
      );
    }
    await cancelRegistration(session.user.id);
    return Response.json({ status: true });
  }
  return auth.handler(request);
}

/** Both HTTP adapters retain auth status/error semantics. */
export async function handleAuthRequest(
  incoming: Request,
  ip: string,
): Promise<Response> {
  try {
    return await dispatchAuthRequest(incoming, ip);
  } catch (error) {
    if (error instanceof ApiError) {
      return Response.json(
        { message: error.message },
        { status: error.status },
      );
    }
    throw error;
  }
}
