import { describe, expect, it, vi } from "vite-plus/test";
import * as Audit from "@caret/typing-engine/audit.server";
import { EngineFailure } from "@caret/typing-engine/failure";
import { runServerAudit } from "../../src/anticheat/audit";

describe("runServerAudit", () => {
  it("resets and retries once on an internal Wasm trap", () => {
    const audit = Audit.serverAudit();
    const compatible = vi.fn(audit.compatible).mockImplementationOnce(() => {
      throw new EngineFailure({
        code: "internal",
        message: "trap",
        recovery: [],
      });
    });
    const getter = vi
      .spyOn(Audit, "serverAudit")
      .mockReturnValue({ ...audit, compatible });
    const reset = vi.spyOn(Audit, "resetServerAudit");
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const ok = runServerAudit("compatible_engine_trap", "trapped", (a) =>
        a.compatible([]),
      );
      expect(ok).toBe(true);
      expect(compatible).toHaveBeenCalledTimes(2);
      expect(reset).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledTimes(1);
    } finally {
      getter.mockRestore();
      reset.mockRestore();
      log.mockRestore();
    }
  });
});
