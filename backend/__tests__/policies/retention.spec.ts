import { expect, it } from "vite-plus/test";
import { isRetainedHttpOperation } from "../../src/http/retention";
import { allOperations } from "../../src/policies/operations";

it("retains every published public HTTP operation", () => {
  const publicOperations = allOperations().filter(
    ({ metadata }) => metadata.authenticationOptions?.isPublic === true,
  );
  expect(publicOperations.length).toBeGreaterThan(0);
  for (const { id } of publicOperations) {
    expect(isRetainedHttpOperation(id), id).toBe(true);
  }
});
