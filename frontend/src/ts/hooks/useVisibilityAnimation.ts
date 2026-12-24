import {
  Accessor,
  createEffect,
  createMemo,
  onCleanup,
  untrack,
} from "solid-js";

import { updateClassNames } from "../utils/cn";
import { applyReducedMotion } from "../utils/misc";

function readOpacity(element: HTMLElement, fallback: string): string {
  if (element.style.opacity !== "") return element.style.opacity;
  const computed = getComputedStyle(element).opacity;
  return computed !== "" ? computed : fallback;
}

export function useVisibilityAnimation(options: {
  element: Accessor<HTMLElement | undefined>;
  isVisible: Accessor<boolean>;
  showDelay: Accessor<number>;
}): void {
  let activeAnimation: Animation | undefined;
  let activeShow:
    | {
        el: HTMLElement;
        from: string;
        duration: number;
        delay: number;
        elapsedOffset: number;
      }
    | undefined;
  // Callers may report the same visibility again (the loader bar is hidden on
  // every keystroke); only a change should restart an animation.
  const isVisible = createMemo(() => options.isVisible());
  const showDelay = createMemo(() => applyReducedMotion(options.showDelay()));

  const stopActive = (commit: boolean): void => {
    activeShow = undefined;
    if (activeAnimation === undefined) return;
    if (commit && activeAnimation.playState !== "finished") {
      try {
        activeAnimation.commitStyles();
      } catch {
        // Hidden/unrendered elements cannot commit; fall back to inline opacity.
      }
    }
    activeAnimation.cancel();
    activeAnimation = undefined;
  };

  const startShowAnimation = (
    el: HTMLElement,
    from: string,
    duration: number,
    delay: number,
    elapsedOffset = 0,
  ): void => {
    el.style.opacity = "1";
    if (duration <= 0 && delay <= 0) return;
    const current = el.animate(
      { opacity: [from, "1"] },
      {
        duration,
        delay,
        easing: "ease-out",
        fill: delay > 0 ? "backwards" : "none",
      },
    );
    activeAnimation = current;
    activeShow = { el, from, duration, delay, elapsedOffset };
    void current.finished.then(
      () => {
        if (activeAnimation !== current) return;
        activeAnimation = undefined;
        activeShow = undefined;
      },
      () => undefined,
    );
  };

  onCleanup(() => {
    stopActive(false);
  });

  createEffect(() => {
    const el = options.element();
    const visible = isVisible();

    if (!el) {
      stopActive(false);
      return;
    }

    stopActive(true);

    const duration = applyReducedMotion(125);

    if (visible) {
      el.className = updateClassNames(el.className, "hidden", false);
      startShowAnimation(
        el,
        readOpacity(el, "0"),
        duration,
        untrack(showDelay),
      );
    } else {
      const from = readOpacity(el, "1");
      el.style.opacity = "0";
      if (duration <= 0) {
        el.className = updateClassNames(el.className, "hidden", true);
        return;
      }
      const current = el.animate(
        { opacity: [from, "0"] },
        { duration, easing: "ease-out" },
      );
      activeAnimation = current;
      void current.finished.then(
        () => {
          if (activeAnimation !== current) return;
          activeAnimation = undefined;
          el.className = updateClassNames(el.className, "hidden", true);
        },
        () => undefined,
      );
    }
  });

  createEffect(() => {
    const nextDelay = showDelay();
    const pending = activeShow;
    const current = activeAnimation;
    if (pending === undefined || current === undefined || pending.delay <= 0) {
      return;
    }
    const currentElapsed =
      typeof current.currentTime === "number" ? current.currentTime : 0;
    if (currentElapsed >= pending.delay) return;
    const totalElapsed = pending.elapsedOffset + currentElapsed;
    const remainingDelay = Math.max(0, nextDelay - totalElapsed);
    if (remainingDelay >= pending.delay - currentElapsed) return;

    activeAnimation = undefined;
    activeShow = undefined;
    current.cancel();
    startShowAnimation(
      pending.el,
      pending.from,
      pending.duration,
      remainingDelay,
      totalElapsed,
    );
  });
}
