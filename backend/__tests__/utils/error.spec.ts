import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import ApiError from "../../src/utils/error";
import * as Misc from "../../src/utils/misc";

describe("ApiError", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves the captured JS stack trace when stack argument is omitted", () => {
    vi.spyOn(Misc, "isDevEnvironment").mockReturnValue(false);
    const error = new ApiError(500, "Something failed");

    expect(error.stack).toContain("error.spec.ts");
    expect(error.message).toBe("Something failed");
  });

  it("masks 5xx message in production when explicit stack detail is supplied", () => {
    vi.spyOn(Misc, "isDevEnvironment").mockReturnValue(false);
    const error = new ApiError(500, "DB detail", "Error: boom\n    at query");

    expect(error.message).toBe(`Internal Server Error ${error.errorId}`);
    expect(error.stack).toContain("DB detail");
    expect(error.stack).toContain("Error: boom");
  });
});
