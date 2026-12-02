import {
  createEffect,
  createSignal,
  JSXElement,
  lazy,
  onCleanup,
  onMount,
  Show,
  Suspense,
} from "solid-js";
import { envConfig } from "virtual:env-config";

import { Fa } from "#shared/components/common/Fa.tsx";
import { getIsScreenshotting } from "#shared/states/core.ts";
import { showErrorNotification } from "#shared/states/notifications.ts";
import { getResultVisible, isTestActive } from "#shared/states/test.ts";
import { cn } from "#shared/utils/cn.ts";

import { subscribeResultConfigChanges } from "../../runtime/result/chart-config";
import { captureTypingRoute } from "../../scope";
import {
  resultState,
  resultWordHighlightEvent,
  setResultElements,
} from "../../state/result";
import { ResultButtons } from "./ResultButtons";
import { ResultLoginTip } from "./ResultLoginTip";
import { ResultReplay } from "./ResultReplay";
import { ResultStats } from "./ResultStats";
import { ResultWatermark } from "./ResultWatermark";
import { ResultWordsHistory } from "./ResultWordsHistory";
import { useResultScreen } from "./useResultScreen";
import { useScreenshotCanvas } from "./useScreenshotCanvas";

const ResultChart = lazy(async () =>
  import("./ResultChart").then((m) => ({ default: m.ResultChart })),
);

export function Result(): JSXElement {
  subscribeResultConfigChanges();
  let resultEl: HTMLDivElement | undefined;
  let wrapperEl: HTMLDivElement | undefined;
  const [chartRequested, setChartRequested] = createSignal(false);
  let preloadStarted = false;
  const requestChart = (): void => {
    if (preloadStarted) return;
    preloadStarted = true;
    const lease = captureTypingRoute();
    void ResultChart.preload()
      .then(() => {
        if (lease.isCurrent()) setChartRequested(true);
      })
      .catch((error: unknown) =>
        showErrorNotification("Could not load result chart", { error }),
      );
  };
  createEffect(() => {
    // Warm the chart while typing; also mount whenever a result is built or shown.
    const warmup =
      isTestActive() && (!envConfig.isDevelopment || envConfig.devPrefetch);
    if (warmup || resultState.stats !== undefined || getResultVisible()) {
      requestChart();
    }
  });

  useScreenshotCanvas();
  useResultScreen(() => resultEl);

  onMount(() => {
    onCleanup(
      setResultElements(
        resultEl as HTMLDivElement,
        wrapperEl as HTMLDivElement,
      ),
    );
  });

  return (
    // class stays static: result.ts/test-ui show, hide and fade #result.
    // col-[full-width]: the mount breaks `.content-grid > .full-width`
    <div
      id="result"
      ref={(el) => (resultEl = el)}
      class="content-grid full-width col-[full-width] row-start-2 hidden outline-none"
      tabIndex={-1}
    >
      <Show when={resultState.noStress}>
        <div class="noStressMessage col-[1/3] pb-8 text-center text-[2rem]">
          <Fa icon="fa-check" />
        </div>
      </Show>
      <div
        ref={(el) => (wrapperEl = el)}
        class={cn(
          "wrapper grid grid-cols-[auto_1fr] items-center gap-4 [grid-template-areas:'stats_chart'_'morestats_morestats'] max-md:grid-cols-[minmax(0,1fr)] max-md:[grid-template-areas:'stats'_'chart'_'morestats'] [:where(&)_button]:p-[1em_2em]",
          getIsScreenshotting() && "noBalloons",
        )}
      >
        <ResultStats />
        <Show when={chartRequested()}>
          <Suspense>
            <ResultChart
              onHighlightWords={(firstWordIndex, lastWordIndex) =>
                resultWordHighlightEvent.dispatch({
                  type: "highlight",
                  firstWordIndex,
                  lastWordIndex,
                })
              }
              onHoverChange={(hovering) =>
                resultWordHighlightEvent.dispatch({
                  type: "hoverChart",
                  hovering,
                })
              }
            />
          </Suspense>
        </Show>
        <div class="bottom col-[1/-1]">
          <ResultWordsHistory />
          <ResultReplay />
          <ResultButtons />
        </div>
        <ResultLoginTip />
        <ResultWatermark />
      </div>
    </div>
  );
}
