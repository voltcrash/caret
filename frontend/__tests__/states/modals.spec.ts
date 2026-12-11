import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { mountApplication } from "../../src/app/application";
import {
  completeModalHide,
  hideModal,
  hideModalAndClearChain,
  isModalChained,
  isModalOpen,
  registerModalHost,
  showModal,
} from "../../src/ts/states/modals";
import {
  createTestApplication,
  releaseTestApplication,
} from "../__harness__/test-application";

releaseTestApplication();
let dispose: () => void;

beforeEach(() => {
  const root = createTestApplication();
  const release = mountApplication(root.application);
  dispose = () => {
    release();
    root.dispose();
  };
});

afterEach(() => {
  dispose();
});

describe("modal stack visibility", () => {
  it("keeps Cookies visibility independent of the exclusive modal stack", () => {
    const unregisterCommandline = registerModalHost("Commandline");
    const unregisterCookies = registerModalHost("Cookies");
    try {
      showModal("Commandline");
      expect(isModalOpen("Commandline")).toBe(true);

      // Consent arriving while the command palette is open must leave it open.
      showModal("Cookies");
      expect(isModalOpen("Commandline")).toBe(true);
      expect(isModalOpen("Cookies")).toBe(true);
      expect(isModalChained("Commandline")).toBe(false);
      expect(isModalChained("Cookies")).toBe(false);

      // Closing the command palette does not close or chain consent.
      hideModal("Commandline");
      completeModalHide("Commandline");
      expect(isModalOpen("Commandline")).toBe(false);
      expect(isModalOpen("Cookies")).toBe(true);

      // Opening another modal while consent is visible leaves consent open.
      showModal("Commandline");
      expect(isModalOpen("Commandline")).toBe(true);
      expect(isModalOpen("Cookies")).toBe(true);

      // Dismissing consent leaves the active modal untouched.
      hideModal("Cookies");
      expect(isModalOpen("Cookies")).toBe(false);
      expect(isModalOpen("Commandline")).toBe(true);
    } finally {
      unregisterCookies();
      unregisterCommandline();
    }
  });

  it("does not interrupt a pending modal close when consent opens or closes", () => {
    const unregisterCommandline = registerModalHost("Commandline");
    const unregisterCustomText = registerModalHost("CustomText");
    const unregisterCookies = registerModalHost("Cookies");
    try {
      showModal("Commandline");
      showModal("CustomText");
      expect(isModalOpen("Commandline")).toBe(false);
      expect(isModalOpen("CustomText")).toBe(false);

      showModal("Cookies");
      hideModalAndClearChain("Cookies");
      expect(isModalOpen("Cookies")).toBe(false);

      completeModalHide("Commandline");
      expect(isModalOpen("CustomText")).toBe(true);
    } finally {
      unregisterCookies();
      unregisterCustomText();
      unregisterCommandline();
    }
  });
});
