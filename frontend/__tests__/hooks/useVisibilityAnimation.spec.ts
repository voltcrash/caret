import { batch, createRoot, createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { useVisibilityAnimation } from "../../src/ts/hooks/useVisibilityAnimation";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useVisibilityAnimation", () => {
  it("animates only when visibility changes", () => {
    const element = document.createElement("div");
    document.body.append(element);
    const animateSpy = vi.spyOn(element, "animate");
    const [state, setState] = createSignal<{ visible: boolean }>({
      visible: false,
    });
    const dispose = createRoot((dispose) => {
      useVisibilityAnimation({
        element: () => element,
        isVisible: () => state().visible,
      });
      return dispose;
    });
    expect(animateSpy).toHaveBeenCalledTimes(1);

    // A fresh but equal state, like hiding an already hidden loader bar.
    setState({ visible: false });
    setState({ visible: false });
    expect(animateSpy).toHaveBeenCalledTimes(1);

    setState({ visible: true });
    expect(animateSpy).toHaveBeenCalledTimes(2);
    expect(element.style.opacity).toBe("1");
    expect(element.className).not.toContain("hidden");
    dispose();
    element.remove();
  });

  it("commits in-flight opacity when visibility reverses mid-animation", () => {
    const element = document.createElement("div");
    document.body.append(element);
    const [visible, setVisible] = createSignal(true);
    const dispose = createRoot((dispose) => {
      useVisibilityAnimation({
        element: () => element,
        isVisible: visible,
        showAnimationOptions: { duration: 100 },
        hideAnimationOptions: { duration: 100 },
      });
      return dispose;
    });

    element.getAnimations().forEach((anim) => anim.finish());

    setVisible(false);
    const hideAnim = element.getAnimations()[0];
    expect(hideAnim).toBeDefined();
    if (hideAnim) hideAnim.currentTime = 50;

    setVisible(true);
    const showAnim = element.getAnimations()[0];
    expect(showAnim).toBeDefined();
    const effect = showAnim?.effect as KeyframeEffect;
    const fromOpacity = Number(effect.getKeyframes()[0]?.["opacity"]);
    expect(fromOpacity).toBeGreaterThan(0);
    expect(fromOpacity).toBeLessThan(1);

    dispose();
    expect(element.getAnimations()).toHaveLength(0);
    element.remove();
  });

  it("reads reactive show delay and cuts short a pending delay when instant activates", () => {
    const element = document.createElement("div");
    document.body.append(element);
    const animateSpy = vi.spyOn(element, "animate");
    const [visible, setVisible] = createSignal(false);
    const [instant, setInstant] = createSignal(false);

    const dispose = createRoot((dispose) => {
      useVisibilityAnimation({
        element: () => element,
        isVisible: visible,
        showAnimationOptions: () => ({ delay: instant() ? 0 : 125 }),
      });
      return dispose;
    });

    // Direct instant show starts with delay 0 in a single animate call.
    batch(() => {
      setVisible(true);
      setInstant(true);
    });
    expect(animateSpy).toHaveBeenCalledTimes(2);
    expect(element.getAnimations()[0]?.effect?.getTiming().delay).toBe(0);

    // Turning instant off while already visible does not restart the animation.
    setInstant(false);
    expect(animateSpy).toHaveBeenCalledTimes(2);

    // Hide, then start delayed show and upgrade to instant mid-delay.
    setVisible(false);
    element.getAnimations().forEach((anim) => anim.finish());

    setVisible(true);
    const delayed = element.getAnimations()[0];
    expect(delayed?.effect?.getTiming().delay).toBe(125);
    if (delayed) delayed.currentTime = 20;

    setInstant(true);
    const promoted = element.getAnimations()[0];
    expect(promoted?.effect?.getTiming().delay).toBe(0);

    dispose();
    element.remove();
  });

  it("ignores late delay reductions and preserves elapsed time across successive reductions", () => {
    const element = document.createElement("div");
    document.body.append(element);
    const animateSpy = vi.spyOn(element, "animate");
    const [visible, setVisible] = createSignal(false);
    const [delay, setDelay] = createSignal(200);

    const dispose = createRoot((dispose) => {
      useVisibilityAnimation({
        element: () => element,
        isVisible: visible,
        showAnimationOptions: () => ({ delay: delay() }),
      });
      return dispose;
    });

    // Successive delay reductions measure from original show start (30 + 20 = 50ms elapsed).
    setVisible(true);
    const first = element.getAnimations()[0];
    expect(first?.effect?.getTiming().delay).toBe(200);
    if (first) first.currentTime = 30;

    setDelay(100);
    const second = element.getAnimations()[0];
    expect(second?.effect?.getTiming().delay).toBe(70);
    if (second) second.currentTime = 20;

    setDelay(60);
    const third = element.getAnimations()[0];
    expect(third?.effect?.getTiming().delay).toBe(10);

    // Once past the delay phase, reducing delay further does not restart the animation.
    const callsBeforeLateReduction = animateSpy.mock.calls.length;
    if (third) third.currentTime = 15;
    setDelay(0);
    expect(animateSpy).toHaveBeenCalledTimes(callsBeforeLateReduction);

    dispose();
    element.remove();
  });
});
