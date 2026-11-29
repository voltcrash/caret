import "@tanstack/solid-start/server-only";
import {
  appendResponseHeader,
  setResponseHeader,
  setResponseStatus,
} from "@tanstack/solid-start/server";
import {
  admit,
  assertAvailable,
  describeFailure,
  execute,
  type Invocation,
  type OperationData,
  type PolicyScope,
  type RawOperationInput,
} from "@caret/backend/policies/operation-runner";
import type { OperationId } from "@caret/backend/policies/operations";
import { edgeCacheControl } from "@caret/backend/policies/edge-cache";
import type { OperationResult } from "../data/operation-result";
import type { ServiceContext as RequestContext } from "./context.server";

function invocation(request: RequestContext): Invocation {
  // SSR documents carry a nonce and the viewer's state; never share them.
  const cacheFor = request.rpc
    ? (seconds: number): void => {
        setResponseHeader("Cache-Control", edgeCacheControl(seconds));
      }
    : undefined;
  // Rate-limit headers describe one operation; a document runs several.
  const setHeader = request.rpc
    ? setResponseHeader
    : (): void => {
        // SSR documents carry no per-operation policy headers.
      };
  return {
    runtime: request.runtime,
    requestId: request.requestId,
    background: request.background,
    headers: request.request.headers,
    clientIp: request.clientIp,
    setHeader,
    appendCookie: (cookie) => {
      appendResponseHeader("Set-Cookie", cookie);
    },
    cacheFor,
  };
}

/** Run request-wide admission gates once per request and share across SSR calls. */
export async function admitRequest(
  request: RequestContext,
  call: Invocation = invocation(request),
): Promise<PolicyScope> {
  return await (request.admission ??= admit(call));
}

/**
 * One operation through the shared policy runner and its registered service.
 * Identical for SSR and direct RPC; no loopback HTTP. Responses are validated
 * against the contract, so only declared DTO fields leave the server.
 */
export async function callOperation<K extends OperationId>(
  request: RequestContext,
  id: K,
  input: RawOperationInput,
): Promise<OperationResult<OperationData<K>>> {
  const call = invocation(request);
  // SSR documents run several operations, some reading the viewer's own data;
  // request-wide gates run once per request.
  let scope: PolicyScope | undefined;
  try {
    const admitted = await admitRequest(request, call);
    // `execute` replaces `scope.actor` per operation; keep the shared one intact.
    scope = { ...admitted };
    assertAvailable(call, scope, id.startsWith("configuration."));
    const outcome = await execute(call, scope, id, input, {
      validateResponse: true,
    });
    if (!outcome.ok) {
      if (request.rpc) setResponseStatus(outcome.status);
      return outcome;
    }
    return { ...outcome, status: 200 };
  } catch (error) {
    const failure = await describeFailure(error, call, scope, id);
    // SSR calls share the document response; only a direct call owns a status.
    if (request.rpc) setResponseStatus(failure.status);
    return { ok: false, status: failure.status, message: failure.message };
  }
}

/** For loaders and pages whose query/route boundary handles a thrown error. */
export async function runOperation<K extends OperationId>(
  request: RequestContext,
  id: K,
  input: RawOperationInput,
): Promise<OperationData<K>> {
  const result = await callOperation(request, id, input);
  if (!result.ok) throw new Error(result.message);
  return result.data;
}
