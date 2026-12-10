import { XpBreakdown } from "@caret/schemas/results";
import { isSafeNumber } from "@caret/util/numbers";
import {
  createSignal,
  For,
  JSXElement,
  onCleanup,
  onMount,
  ParentProps,
} from "solid-js";

import { createEvent } from "../../../hooks/createEvent";
import { createSignalWithSetters } from "../../../hooks/createSignalWithSetters";
import { createEffectOn } from "../../../hooks/effects";
import {
  skipBreakdownEvent,
  getXpBarData,
  setAnimatedLevel,
} from "../../../states/header";
import { getFocus } from "../../../states/test";
import { getXpDetails } from "../../../utils/levels";
import { applyReducedMotion, sleep } from "../../../utils/misc";
import { Bar } from "../../common/Bar";
import { FadeShow } from "../../common/FadeShow";

type BreakdownItem = {
  label: string;
  amount: number | string;
};

const FLASH_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

function BreakdownRow(props: { item: BreakdownItem }): JSXElement {
  let rowEl: HTMLDivElement | undefined;
  let enterAnim: Animation | undefined;

  onMount(() => {
    const duration = applyReducedMotion(125);
    if (!rowEl || duration <= 0) return;
    enterAnim = rowEl.animate(
      {
        opacity: ["0", "1"],
        transform: ["translateX(10px)", "translateX(0px)"],
      },
      { duration, easing: "ease-out" },
    );
  });

  onCleanup(() => {
    enterAnim?.cancel();
    enterAnim = undefined;
  });

  return (
    <div ref={(el) => (rowEl = el)} class="flex justify-end gap-4 px-2 text-xs">
      <span class="w-max text-text">{props.item.label}</span>
      <span
        class={
          typeof props.item.amount === "number" && props.item.amount < 0
            ? "text-error"
            : "text-main"
        }
      >
        {typeof props.item.amount === "string"
          ? props.item.amount
          : props.item.amount >= 0
            ? `+${props.item.amount}`
            : `${props.item.amount}`}
      </span>
    </div>
  );
}

export function AccountXpBar(): JSXElement {
  type Phase = "hidden" | "bar" | "breakdown" | "holdingBreakdown" | "skipped";
  const [phase, setPhase] = createSignal<Phase>("hidden");
  const getShowBar = (): boolean => phase() !== "hidden";
  const getShowBreakdown = (): boolean =>
    phase() === "breakdown" || phase() === "holdingBreakdown";
  const breakdownStopped = (): boolean =>
    phase() === "skipped" || phase() === "hidden";
  const [getBreakdownItems, setBreakdownItems] = createSignal<BreakdownItem[]>(
    [],
  );
  const [getBarPercent, setBarPercent] = createSignal(0);
  const [getBarAnimationDuration, setBarAnimationDuration] = createSignal(0);
  const [getBarAnimationEase, setBarAnimationEase] = createSignal("out(5)");

  const animationEvent = createEvent();
  const [getTotal, { setTotal }] = createSignalWithSetters(0)({
    setTotal: (set, value: number) => {
      set(value);
      animationEvent.dispatch();
    },
  });

  let totalEl: HTMLDivElement | undefined;
  let flashAnimation: Animation | undefined;

  onCleanup(() => {
    runId++;
    flashAnimation?.cancel();
    flashAnimation = undefined;
  });

  let runId = 0;

  animationEvent.useListener(() => {
    const duration = applyReducedMotion(2000);
    if (!totalEl || duration <= 0) return;
    flashAnimation?.cancel();
    const rand = (Math.random() * 2 - 1) / 4;
    const rand2 = (Math.random() + 1) / 2;
    const current = totalEl.animate(
      {
        transform: [
          `scale(${1 + 0.5 * rand2}) rotate(${10 * rand}deg)`,
          "scale(1) rotate(0deg)",
        ],
      },
      { duration, easing: FLASH_EASE },
    );
    flashAnimation = current;
    void current.finished.then(
      () => {
        if (flashAnimation === current) flashAnimation = undefined;
      },
      () => undefined,
    );
  });

  const addItem = (label: string, amount: number | string): void => {
    setBreakdownItems((items) => [...items, { label, amount }]);
  };

  skipBreakdownEvent.useListener(async () => {
    if (phase() !== "breakdown") return;

    const myId = runId; // capture before first await
    const data = getXpBarData();
    if (!data) return;

    const breakdown = data.breakdown;
    if (!getShowBreakdown() || !breakdown) return;

    setPhase("skipped");
    setBreakdownItems([]);
    setTotal(data.addedXp);
    await sleep(3000);
    if (runId !== myId) return;
    setAnimatedLevel(undefined);
    setPhase("hidden");
  });

  createEffectOn(getXpBarData, async (data) => {
    const myId = ++runId;
    const isStale = (): boolean => runId !== myId;
    if (data !== null) {
      const breakdown = data.breakdown;
      const promises = [];
      if (breakdown) {
        promises.push(runBreakdown(breakdown, isStale));
        setPhase("breakdown");
      } else {
        setPhase("bar");
        setBreakdownItems([]);
        setTotal(data.addedXp);
      }
      await sleep(125);
      if (isStale()) return;

      promises.push(
        fullBarAnimation(
          data.resultingXp - data.addedXp,
          data.resultingXp,
          isStale,
        ),
      );
      if (phase() === "skipped") return;
      await Promise.all(promises);
      if (isStale() || breakdownStopped()) return;
      if (breakdown) setPhase("holdingBreakdown");
      await sleep(4000);
      if (isStale() || breakdownStopped()) return;
      setPhase("bar");
      await sleep(1000);
      if (isStale() || breakdownStopped()) return;
      setAnimatedLevel(undefined);
      setPhase("hidden");
    }
  });

  const runBreakdown = async (
    breakdown: XpBreakdown,
    isStale: () => boolean,
  ): Promise<void> => {
    const delay = 500;
    setBreakdownItems([]);
    let total = breakdown.base ?? 0;
    setTotal(total);

    addItem("time typing", breakdown.base ?? 0);

    if (isSafeNumber(breakdown.fullAccuracy)) {
      await sleep(delay);
      if (isStale() || breakdownStopped()) return;
      total += breakdown.fullAccuracy;
      setTotal(total);
      addItem("perfect", breakdown.fullAccuracy);
    } else if (isSafeNumber(breakdown.corrected)) {
      await sleep(delay);
      if (isStale() || breakdownStopped()) return;
      total += breakdown.corrected;
      setTotal(total);
      addItem("clean", breakdown.corrected);
    }

    if (isSafeNumber(breakdown.quote)) {
      await sleep(delay);
      if (isStale() || breakdownStopped()) return;
      total += breakdown.quote;
      setTotal(total);
      addItem("quote", breakdown.quote);
    } else {
      if (isSafeNumber(breakdown.punctuation)) {
        await sleep(delay);
        if (isStale() || breakdownStopped()) return;
        total += breakdown.punctuation;
        setTotal(total);
        addItem("punctuation", breakdown.punctuation);
      }
      if (isSafeNumber(breakdown.numbers)) {
        await sleep(delay);
        if (isStale() || breakdownStopped()) return;
        total += breakdown.numbers;
        setTotal(total);
        addItem("numbers", breakdown.numbers);
      }
    }

    if (isSafeNumber(breakdown.funbox)) {
      await sleep(delay);
      if (isStale() || breakdownStopped()) return;
      total += breakdown.funbox;
      setTotal(total);
      addItem("funbox", breakdown.funbox);
    }

    if (isSafeNumber(breakdown.streak)) {
      await sleep(delay);
      if (isStale() || breakdownStopped()) return;
      total += breakdown.streak;
      setTotal(total);
      addItem("streak", breakdown.streak);
    }

    if (isSafeNumber(breakdown.accPenalty) && breakdown.accPenalty > 0) {
      await sleep(delay);
      if (isStale() || breakdownStopped()) return;
      total -= breakdown.accPenalty;
      setTotal(total);
      addItem("accuracy penalty", -breakdown.accPenalty);
    }

    if (isSafeNumber(breakdown.incomplete) && breakdown.incomplete > 0) {
      await sleep(delay);
      if (isStale() || breakdownStopped()) return;
      total += breakdown.incomplete;
      setTotal(total);
      addItem("incomplete tests", breakdown.incomplete);
    }

    if (isSafeNumber(breakdown.configMultiplier)) {
      await sleep(delay);
      if (isStale() || breakdownStopped()) return;
      total *= breakdown.configMultiplier;
      setTotal(total);
      addItem("global multiplier", `x${breakdown.configMultiplier}`);
    }

    if (isSafeNumber(breakdown.daily)) {
      await sleep(delay);
      if (isStale() || breakdownStopped()) return;
      total += breakdown.daily;
      setTotal(total);
      addItem("daily bonus", breakdown.daily);
    }
  };

  const animateBar = async (
    percent: number,
    duration: number,
    isStale: () => boolean,
  ): Promise<void> => {
    if (isStale()) return;
    setBarAnimationDuration(duration);
    setBarPercent(percent);
    await sleep(duration);
    if (!isStale()) setBarAnimationDuration(0);
  };

  const fullBarAnimation = async (
    fromXp: number,
    toXp: number,
    isStale: () => boolean,
  ): Promise<void> => {
    const prevDetails = getXpDetails(fromXp);
    const newDetails = getXpDetails(toXp);

    const startingLevel = prevDetails.levelFloat;
    const endingLevel = newDetails.levelFloat;

    const difference = newDetails.levelFloat - prevDetails.levelFloat;

    await animateBar(prevDetails.levelProgressPercent, 0, isStale);
    if (isStale()) return;

    if (endingLevel % 1 === 0) {
      // Exact level up, animate to 100% then reset to 0% for next level
      setBarAnimationEase("out(5)");
      await animateBar(100, 1000, isStale);
      if (isStale()) return;
      setAnimatedLevel(Math.floor(endingLevel));
      await animateBar(0, 0, isStale);
    } else if (Math.floor(startingLevel) === Math.floor(endingLevel)) {
      // Same level, just animate to the new percentage
      setBarAnimationEase("out(5)");
      await animateBar(newDetails.levelProgressPercent, 1000, isStale);
    } else {
      // Multiple levels gained, animate to 100% for each intermediate level
      const quickSpeed = Math.min(1000 / difference, 200);
      let toAnimate = difference;

      let firstOneDone = false;
      let animationDuration = quickSpeed;
      let decrement = 1 - (startingLevel % 1);
      let currentLevel = Math.floor(startingLevel);

      setBarAnimationEase("linear");

      do {
        if (isStale()) return;

        if (firstOneDone) {
          await animateBar(0, 0, isStale);
          decrement = 1;
        }

        await animateBar(100, animationDuration, isStale);
        currentLevel += 1;
        setAnimatedLevel(currentLevel);

        toAnimate -= decrement;
        firstOneDone = true;
      } while (toAnimate > 1);

      if (isStale()) return;

      await animateBar(0, 0, isStale);

      if (isStale()) return;

      setBarAnimationEase("out(5)");
      await animateBar(newDetails.levelProgressPercent, 1000, isStale);
    }
  };

  const XPBar = () => (
    <FadeShow when={getShowBar() && !getFocus()}>
      <div class="absolute top-full right-0 mt-1 w-full">
        <div class="text-[0.5em]">
          <Bar
            fill="main"
            bg="sub-alt"
            percent={getBarPercent()}
            animationDuration={getBarAnimationDuration()}
            animationEase={getBarAnimationEase()}
          />
        </div>
      </div>
    </FadeShow>
  );

  const Total = () => (
    <FadeShow when={getShowBar() && !getFocus()}>
      <div
        ref={(el) => (totalEl = el)}
        class="w-max justify-self-end p-2 text-base font-bold text-main"
      >
        +{getTotal()}
      </div>
    </FadeShow>
  );

  const Breakdown = () => (
    <FadeShow when={getShowBreakdown() && !getFocus()} class="mb-2">
      <For each={getBreakdownItems()} fallback={null}>
        {(item) => <BreakdownRow item={item} />}
      </For>
    </FadeShow>
  );

  const BlurredBackground = (props: ParentProps) => (
    <div class="absolute top-full right-0 mt-2 grid min-w-full justify-end rounded-b text-right text-sm backdrop-blur-sm">
      {props.children}
    </div>
  );

  return (
    <>
      <XPBar />
      <BlurredBackground>
        <Total />
        <Breakdown />
      </BlurredBackground>
    </>
  );
}
