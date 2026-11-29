import "@tanstack/solid-start/server-only";
import { runtime } from "@caret/backend/runtime";
import { clientIp } from "@caret/backend/client-ip";
import type { PolicyScope } from "@caret/backend/policies/operation-runner";

export type ServiceContext = {
  runtime: ReturnType<typeof runtime>;
  request: Request;
  requestId: string;
  clientIp: string;
  background: (task: Promise<unknown>) => void;
  /** A direct function call owns its response; SSR reads must not set the document status. */
  rpc: boolean;
  /** Request-wide gates (root limit, bad auth, configuration) run once per request. */
  admission?: Promise<PolicyScope>;
};

export function createServiceContext(
  request: Request,
  rpc: boolean,
): ServiceContext {
  const scope = runtime();
  return {
    runtime: scope,
    request,
    requestId: scope.request?.requestId ?? crypto.randomUUID(),
    clientIp: clientIp(request.headers, scope.env.MODE === "dev"),
    rpc,
    background: (task: Promise<unknown>): void => {
      const handled = task.catch((error: unknown) =>
        console.error("Background task failed", error),
      );
      scope.execution?.waitUntil(handled);
    },
  };
}
