import { cleanup, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  setWarning: undefined as ((value: boolean) => void) | undefined,
}));
vi.mock("../../src/features/typing/state/out-of-focus", async () => {
  const { createSignal: makeSignal } = await import("solid-js");
  const [showOutOfFocusWarning, setWarning] = makeSignal(false);
  state.setWarning = setWarning;
  return { showOutOfFocusWarning };
});
vi.mock("../../src/features/typing/components/words/config", () => ({
  onWordsConfigChange: vi.fn(),
}));
vi.mock("../../src/features/typing/components/words/rendering", () => ({
  disposeWordRendering: vi.fn(),
}));
import { Words } from "../../src/features/typing/components/Words";
import { setIsJoiningScript } from "../../src/features/typing/state/direction";
import { setConfigStore } from "../../src/ts/config/store";
import {
  setReadAheadDisabled,
  setWordsVisible,
} from "../../src/ts/states/funbox";

afterEach(() => {
  cleanup();
  state.setWarning?.(false);
  setReadAheadDisabled(false);
  setWordsVisible(true);
  setIsJoiningScript(false);
  setConfigStore("tapeMode", "off");
});

it("derives blur, funbox, and config classes declaratively on #words", () => {
  setConfigStore("tapeMode", "letter");
  setIsJoiningScript(true);
  const [mounted, setMounted] = createSignal<HTMLDivElement>();
  render(() => <Words ref={setMounted} />);
  const element = mounted();
  expect(element).toBeDefined();
  if (element === undefined) return;
  element.innerHTML = "<div class='word'><letter>a</letter></div>";

  setReadAheadDisabled(true);
  state.setWarning?.(true);
  expect(element).toHaveClass(
    "tape",
    "joiningScript",
    "read_ahead_disabled",
    "blurred",
    "opacity-25",
    "blur-[4px]",
  );
  expect(element.style.transition).toBe("0.25s");
  expect(element.querySelector("letter")?.textContent).toBe("a");
  state.setWarning?.(false);
  expect(element).not.toHaveClass("blurred", "opacity-25", "blur-[4px]");
  expect(element).toHaveClass("tape", "read_ahead_disabled");
  expect(element.style.transition).toBe("none");
  setWordsVisible(false);
  expect(element).toHaveClass("hidden");
  setReadAheadDisabled(false);
  expect(element).not.toHaveClass("read_ahead_disabled");
  setWordsVisible(true);
  expect(element).not.toHaveClass("hidden");
});
