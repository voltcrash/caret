import "@tanstack/solid-start/server-only";
import { getRequestHeader } from "@tanstack/solid-start/server";

const SESSION_COOKIE =
  /(?:^|[;,])\s*(?:__Secure-)?caret[.-]session_token\s*=[^;\s]/;

/** Presence-only check for SSR chrome; never parses or trusts session cookies. */
export function hasSessionCookie(): boolean {
  return SESSION_COOKIE.test(getRequestHeader("cookie") ?? "");
}
