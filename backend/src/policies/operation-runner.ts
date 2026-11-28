import { checkZodSchema } from "@caret/contracts/contract";
import { getCachedConfiguration } from "../init/configuration";
import { GUEST, type ServiceContext } from "../services/context";
import {
  developmentOnlyOperations,
  operationServices,
  type OperationServices,
} from "../services/operations/registry";
import ApiError from "../utils/error";
import Logger from "../utils/logger";
import { isDevEnvironment } from "../utils/misc";
import type { ApiResponse } from "../utils/api-response";
import { authenticate } from "./authentication";
import { verifyConfiguration } from "./configuration";
import { getOperation, type OperationId } from "./operations";
import { verifyPermissions } from "./permission";
import { EDGE_CACHE_SECONDS } from "./edge-cache";
import { ROOT_LIMIT } from "./rate-counter";
import {
  assertGoodAuthentication,
  badAuthenticationPoints,
  enforceLimit,
  enforceOperationLimit,
  recordBadAuthentication,
  type SetPolicyHeader,
} from "./rate-limit";
import {
  validateOperationInput,
  type InputValidation,
  type ValidationFailure,
} from "./validation";

type ValidatedInput = Extract<InputValidation, { success: true }>["input"];

/** One HTTP request or server-function call, as seen by policies. */
export type Invocation = {
  runtime: ServiceContext["runtime"];
  requestId: string;
  background: ServiceContext["background"];
  headers: Headers;
  /** Trusted client address (see `client-ip`). */
  clientIp: string;
  setHeader: SetPolicyHeader;
  /** Adds a Set-Cookie header (refreshed session cookie cache). */
  appendCookie?: (cookie: string) => void;
  /** Marks a successful response shareable at the edge; absent for SSR. */
  cacheFor?: (seconds: number) => void;
};

/** Identity/config/client state shared by every policy of one invocation. */
export type PolicyScope = Pick<
  ServiceContext,
  "actor" | "configuration" | "client"
>;

export type RawOperationInput = {
  params?: unknown;
  query?: unknown;
  body?: unknown;
  headers?: unknown;
};

type ServiceOf<K extends OperationId> = OperationServices[K];
export type OperationRequest<K extends OperationId> = Parameters<
  ServiceOf<K>
>[1];
export type OperationData<K extends OperationId> =
  Awaited<ReturnType<ServiceOf<K>>> extends ApiResponse<infer T> ? T : never;

export type OperationOutcome<K extends OperationId> =
  | { ok: true; message: string; data: OperationData<K> }
  | ({ ok: false; status: 422 } & ValidationFailure);

/** Request-wide gates; run once before any operation is selected. */
export async function admit(invocation: Invocation): Promise<PolicyScope> {
  const actor = { ...GUEST };
  const client = {
    ip: invocation.clientIp,
    userAgent: invocation.headers.get("user-agent") ?? undefined,
  };
  // Independent gates; none waits on another's round trip.
  const [configuration, badAuthentication] = await Promise.all([
    getCachedConfiguration(true),
    badAuthenticationPoints(client.ip),
    enforceLimit(
      "root",
      ROOT_LIMIT,
      { actor, client },
      invocation.setHeader,
      false,
    ),
  ]);
  assertGoodAuthentication(configuration, badAuthentication);
  const scope: PolicyScope = { actor, configuration, client };
  const slowdown = scope.configuration.dev.responseSlowdownMs;
  if (invocation.runtime.env.MODE === "dev" && slowdown > 0) {
    await new Promise((resolve) => setTimeout(resolve, slowdown));
  }
  return scope;
}

/** Configuration reads stay available during maintenance. */
export function assertAvailable(
  invocation: Invocation,
  scope: PolicyScope,
  configurationRequest: boolean,
): void {
  if (
    !configurationRequest &&
    (invocation.runtime.env.MAINTENANCE === "true" ||
      scope.configuration.maintenance)
  ) {
    throw new ApiError(503, "Server is down for maintenance");
  }
}

/**
 * Operation policies in their fixed order: authentication, operation limit,
 * configuration gate, permissions, development gate, then contract input.
 * Mutates `scope.actor` so failures record against the resolved identity.
 */
export async function execute<K extends OperationId>(
  invocation: Invocation,
  scope: PolicyScope,
  id: K,
  raw: RawOperationInput,
  options: { validateResponse: boolean },
): Promise<OperationOutcome<K>> {
  const operation = getOperation(id);
  invocation.runtime.metrics.operations.push(id);
  const edgeCached = id in EDGE_CACHE_SECONDS;
  scope.actor = await authenticate({
    headers: invocation.headers,
    options: operation.metadata.authenticationOptions,
    endpoint: id,
    ignoreCookie: edgeCached,
    // Writes and admin reads skip the cookie cache, so revocation applies at once.
    fresh:
      operation.route.method !== "GET" ||
      [operation.metadata.requirePermission].flat().includes("admin"),
    setCookie: edgeCached ? undefined : invocation.appendCookie,
  });
  await enforceOperationLimit(operation.metadata, scope, invocation.setHeader);
  verifyConfiguration(scope.configuration, operation.metadata);
  await verifyPermissions(scope.actor, operation.metadata);
  if (developmentOnlyOperations.has(id) && !isDevEnvironment()) {
    throw new ApiError(
      503,
      "Development endpoints are only available in DEV mode.",
    );
  }
  const validation = validateOperationInput(operation.route, {
    params: raw.params ?? {},
    query: raw.query ?? {},
    body: raw.body ?? {},
    headers: raw.headers,
  });
  if (!validation.success) {
    return {
      ok: false,
      status: 422,
      message: validation.message,
      validationErrors: validation.validationErrors,
    };
  }
  const service = operationServices[id] as (
    context: ServiceContext,
    input: ValidatedInput,
  ) => Promise<ApiResponse<unknown>>;
  const response = await service(
    {
      ...scope,
      runtime: invocation.runtime,
      requestId: invocation.requestId,
      background: invocation.background,
    },
    validation.input,
  );
  const result = { message: response.message, data: response.data };
  if (options.validateResponse) {
    // Keep the former JSON boundary: omit members, stringify dates, and turn
    // sparse calendar entries into null before validation/Start serialization.
    const serialized = JSON.stringify(result);
    const dto = JSON.parse(serialized) as unknown;
    const validated = checkZodSchema(dto, operation.route.responses[200]);
    if (!validated.success) {
      console.error("Invalid service response", {
        operation: id,
        issues: validated.error.issues.map(({ path, code }) => ({
          path: path.join("."),
          code,
        })),
      });
      throw new ApiError(500, "Invalid service response");
    }
    shareable(invocation, id);
    return {
      ok: true,
      ...(validated.data as typeof result),
    } as OperationOutcome<K>;
  }
  shareable(invocation, id);
  return { ok: true, ...result } as OperationOutcome<K>;
}

function shareable(invocation: Invocation, id: OperationId): void {
  const seconds = EDGE_CACHE_SECONDS[id];
  if (seconds !== undefined) invocation.cacheFor?.(seconds);
}

export type OperationFailure = {
  status: number;
  message: string;
  uid: string;
  /** Present for server errors only. */
  errorId?: string;
};

/**
 * HTTP error mapping, bad-authentication accounting and server-error
 * logging; shared so every transport reports failures identically.
 */
export async function describeFailure(
  error: unknown,
  invocation: Invocation,
  scope: PolicyScope | undefined,
  endpoint: string,
): Promise<OperationFailure> {
  const apiError = error instanceof ApiError ? error : undefined;
  const errorId = apiError?.errorId ?? invocation.requestId;
  const uid = apiError?.uid ?? scope?.actor.uid ?? "";
  let status = 500;
  let message: string;
  if (error instanceof URIError || error instanceof SyntaxError) {
    status = 400;
    message = "Unprocessable request";
  } else if (apiError !== undefined) {
    status = apiError.status;
    message = apiError.message;
  } else {
    message = `Something went wrong. Please try again later. - ${errorId}`;
  }
  if (scope !== undefined) await recordBadAuthentication(scope, status);
  const detail = error instanceof Error ? error : new Error(String(error));
  if (!isDevEnvironment() && status >= 500 && status !== 503) {
    // Workers Logs only: a PostgreSQL outage must not turn into PostgreSQL error writes.
    console.error(
      JSON.stringify({
        errorId,
        requestId: invocation.requestId,
        timestamp: Date.now(),
        status,
        uid,
        message: detail.message,
        stack: detail.stack,
        endpoint,
      }),
    );
  } else {
    Logger.error(`Error: ${detail.message} Stack: ${detail.stack}`);
  }
  return status >= 500
    ? { status, message, uid, errorId }
    : { status, message, uid };
}
