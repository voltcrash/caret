import { afterEach, describe, expect, it } from "vite-plus/test";
import { mountApplication } from "../../src/app/application";
import { createBinding } from "../../src/app/binding";
import {
  createTestApplication,
  releaseTestApplication,
} from "../__harness__/test-application";

releaseTestApplication();

const releases: (() => void)[] = [];
afterEach(() => {
  for (const release of releases.splice(0)) release();
});

function mountApp(): () => void {
  const { application, dispose } = createTestApplication();
  const unmount = mountApplication(application);
  const cleanup = (): void => {
    unmount();
    dispose();
  };
  releases.push(cleanup);
  return cleanup;
}

describe("createBinding", () => {
  it("isolates bound handles to the mounted Application", () => {
    const binding = createBinding<string>();
    expect(binding.get()).toBeUndefined();
    expect(() => binding.require("missing")).toThrow("missing");

    const first = mountApp();
    binding.bind("first-app-handle");
    expect(binding.get()).toBe("first-app-handle");
    expect(binding.require("missing")).toBe("first-app-handle");
    first();

    // Even if the first mount never called release, a second Application sees a clean slot.
    expect(binding.get()).toBeUndefined();
    const second = mountApp();
    expect(binding.get()).toBeUndefined();
    const release = binding.bind("second-app-handle");
    expect(binding.get()).toBe("second-app-handle");
    release();
    expect(binding.get()).toBeUndefined();
    second();
  });
});
