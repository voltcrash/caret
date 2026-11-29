import "@tanstack/solid-start/server-only";
import { readUiSession } from "@caret/backend/auth/ui-session";
import { enforceLimit } from "@caret/backend/policies/rate-limit";
import { SESSION_LIMIT } from "@caret/backend/rate-counter";
import { GUEST } from "@caret/backend/services/context";
import {
  setResponseHeader,
  setResponseStatus,
} from "@tanstack/solid-start/server";
import ApiError from "@caret/backend/errors";
import type { SessionState } from "@caret/schemas/auth-session";
import type { ServiceContext } from "./context.server";
import { admitRequest } from "./operation.server";

export async function readSessionState(
  request: ServiceContext,
): Promise<SessionState> {
  try {
    const gate = { actor: GUEST, client: { ip: request.clientIp } };
    // SSR reads share the document response; only a direct call owns headers.
    const header = request.rpc ? setResponseHeader : (): undefined => undefined;
    // Share request-wide admission across SSR calls while keeping the session limit parallel.
    const [scope] = await Promise.all([
      admitRequest(request),
      enforceLimit("auth.session", SESSION_LIMIT, gate, header, false),
    ]);
    return {
      user: await readUiSession(request.request.headers),
      signUpEnabled:
        scope.configuration.users.signUp &&
        !scope.configuration.maintenance &&
        request.runtime.env.MAINTENANCE !== "true",
    };
  } catch (error) {
    if (request.rpc) {
      setResponseStatus(error instanceof ApiError ? error.status : 500);
    }
    throw new Error(
      error instanceof ApiError
        ? error.message
        : `Unable to read session ${request.requestId}`,
    );
  }
}
