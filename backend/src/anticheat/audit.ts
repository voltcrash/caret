import {
  serverAudit,
  resetServerAudit,
  type Audit,
} from "@caret/typing-engine/audit.server";
import { EngineFailure } from "@caret/typing-engine/failure";

/**
 * Runs a server-side Wasm audit call with one reset-and-retry on internal Wasm
 * traps so a stale or trapped instance never cascades into later requests.
 */
export function runServerAudit<T>(
  event: string,
  message: string,
  run: (audit: Audit) => T,
): T {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return run(serverAudit());
    } catch (error) {
      if (!(error instanceof EngineFailure) || error.code !== "internal") {
        throw error;
      }
      resetServerAudit();
      console.error(message, {
        event,
        attempt: attempt + 1,
        cause: error.cause,
      });
      if (attempt === 1) throw error;
    }
  }
  throw new Error("Unreachable audit retry state");
}
