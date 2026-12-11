import { cleanup, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { FadeShow } from "../../../src/ts/components/common/FadeShow";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function stubAnimate(): ReturnType<typeof vi.fn> {
  const animate = vi.fn(() => {
    const animation = {
      playState: "finished",
      cancel: vi.fn(),
      commitStyles: vi.fn(),
      finished: Promise.resolve(),
    };
    return animation as unknown as Animation;
  });
  vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(animate);
  return animate;
}

it("runs an enter animation on visible mount by default", () => {
  const animate = stubAnimate();
  render(() => (
    <FadeShow when={true} duration={250}>
      <span>controls</span>
    </FadeShow>
  ));
  expect(animate).toHaveBeenCalledWith(
    { opacity: ["0", "1"] },
    { duration: 250, easing: "ease-out" },
  );
});

it("skips the enter animation on initial visible mount when skipInitialEnter is set", () => {
  const animate = stubAnimate();
  const [visible, setVisible] = createSignal(true);
  render(() => (
    <FadeShow when={visible()} duration={250} skipInitialEnter>
      <span>controls</span>
    </FadeShow>
  ));
  expect(animate).not.toHaveBeenCalled();

  setVisible(false);
  setVisible(true);
  expect(animate).toHaveBeenLastCalledWith(
    { opacity: ["0", "1"] },
    { duration: 250, easing: "ease-out" },
  );
});

it("animates when toggled from hidden to visible after mount", () => {
  const animate = stubAnimate();
  const [visible, setVisible] = createSignal(false);
  render(() => (
    <FadeShow when={visible()} duration={250}>
      <span>controls</span>
    </FadeShow>
  ));
  expect(animate).not.toHaveBeenCalled();
  setVisible(true);
  expect(animate).toHaveBeenCalledWith(
    { opacity: ["0", "1"] },
    { duration: 250, easing: "ease-out" },
  );
});
