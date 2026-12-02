import {
  Accessor,
  createEffect,
  createMemo,
  onCleanup,
  untrack,
} from "solid-js";

import { updateClassNames } from "../utils/cn";
import { applyReducedMotion } from "../utils/misc";

type VisibilityAnimationOptions = {
  duration?: number;
  delay?: number;
  easing?: string;
  onBegin?: () => void;
  onComplete?: () => void;
};

type AnimationOptionsInput =
  | VisibilityAnimationOptions
  | Accessor<VisibilityAnimationOptions>;

function resolveOptions(
  input: AnimationOptionsInput | undefined,
): VisibilityAnimationOptions | undefined {
  return typeof input === "function" ? input() : input;
}

function readOpacity(element: HTMLElement, fallback: string): string {
  if (element.style.opacity !== "") return element.style.opacity;
  const computed = getComputedStyle(element).opacity;
  return computed !== "" ? computed : fallback;
}

export function useVisibilityAnimation(options: {
  element: Accessor<HTMLElement | undefined>;
  isVisible: Accessor<boolean>;
  showAnimationOptions?: AnimationOptionsInput;
  hideAnimationOptions?: AnimationOptionsInput;
}): void {
  let activeAnimation: Animation | undefined;
  let activeShow:
    | {
        el: HTMLElement;
        from: string;
        duration: number;
        delay: number;
        elapsedOffset: number;
        easing: string;
        onComplete?: () => void;
      }
    | undefined;
  // Callers may report the same visibility again (the loader bar is hidden on
  // every keystroke); only a change should restart an animation.
  const isVisible = createMemo(() => options.isVisible());
  const showDelay = createMemo(() =>
    applyReducedMotion(
      resolveOptions(options.showAnimationOptions)?.delay ?? 0,
    ),
  );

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
    easing: string,
    onComplete?: () => void,
    elapsedOffset = 0,
  ): void => {
    el.style.opacity = "1";
    if (duration <= 0 && delay <= 0) {
      onComplete?.();
      return;
    }
    const current = el.animate(
      { opacity: [from, "1"] },
      {
        duration,
        delay,
        easing,
        fill: delay > 0 ? "backwards" : "none",
      },
    );
    activeAnimation = current;
    activeShow = {
      el,
      from,
      duration,
      delay,
      elapsedOffset,
      easing,
      onComplete,
    };
    void current.finished.then(
      () => {
        if (activeAnimation !== current) return;
        activeAnimation = undefined;
        activeShow = undefined;
        onComplete?.();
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

    const animOptions = untrack(() =>
      resolveOptions(
        visible ? options.showAnimationOptions : options.hideAnimationOptions,
      ),
    );
    const duration = applyReducedMotion(animOptions?.duration ?? 125);
    const delay = applyReducedMotion(animOptions?.delay ?? 0);
    const easing = animOptions?.easing ?? "ease-out";

    if (visible) {
      el.className = updateClassNames(el.className, "hidden", false);
      animOptions?.onBegin?.();
      const from = readOpacity(el, "0");
      startShowAnimation(
        el,
        from,
        duration,
        delay,
        easing,
        animOptions?.onComplete,
      );
    } else {
      animOptions?.onBegin?.();
      const from = readOpacity(el, "1");
      el.style.opacity = "0";
      if (duration <= 0 && delay <= 0) {
        el.className = updateClassNames(el.className, "hidden", true);
        animOptions?.onComplete?.();
      } else {
        const current = el.animate(
          { opacity: [from, "0"] },
          {
            duration,
            delay,
            easing,
            fill: delay > 0 ? "backwards" : "none",
          },
        );
        activeAnimation = current;
        void current.finished.then(
          () => {
            if (activeAnimation !== current) return;
            activeAnimation = undefined;
            el.className = updateClassNames(el.className, "hidden", true);
            animOptions?.onComplete?.();
          },
          () => undefined,
        );
      }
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
      pending.easing,
      pending.onComplete,
      totalElapsed,
    );
  });
}
