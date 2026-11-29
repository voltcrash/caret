import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { __testing } from "../../../../../src/ts/config/testing";
import { setWordsHaveTab } from "../../../../../src/ts/states/test";
import { setLastBailoutAttempt } from "../../../../../src/features/typing/input/state";
import { onKeydown } from "../../../../../src/features/typing/input/handlers/keydown";

vi.mock(
  "../../../../../src/features/typing/input/handlers/insert-text",
  () => ({
    emulateInsertText: vi.fn(async () => undefined),
  }),
);
vi.mock("../../../../../src/features/typing/runtime/quick-restart", () => ({
  canQuickRestart: () => false,
}));

describe("onKeydown synchronous preventDefault", () => {
  beforeEach(() => {
    __testing.replaceConfig({
      mode: "time",
      time: 60,
      words: 50,
      layout: "default",
      funbox: [],
      oppositeShiftMode: "off",
    });
    setWordsHaveTab(false);
    setLastBailoutAttempt(-1);
  });

  it("cancels Tab synchronously when words contain tabs", () => {
    setWordsHaveTab(true);
    const event = new KeyboardEvent("keydown", {
      key: "Tab",
      code: "Tab",
      cancelable: true,
    });
    onKeydown(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("cancels first shift+enter bailout attempt synchronously", () => {
    __testing.replaceConfig({ mode: "time", time: 300 });
    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      code: "Enter",
      shiftKey: true,
      cancelable: true,
    });
    onKeydown(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("prevents double-insert synchronously while a non-default layout is still loading", () => {
    __testing.replaceConfig({ layout: "dvorak" });
    const event = new KeyboardEvent("keydown", {
      key: "a",
      code: "KeyA",
      cancelable: true,
    });
    onKeydown(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
