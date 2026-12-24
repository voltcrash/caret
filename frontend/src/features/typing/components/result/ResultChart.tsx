import type { Theme } from "@caret/web-shared/theme-colors";
import type {
  CartesianScaleOptions,
  Chart,
  ChartData,
  ChartDataset,
  ChartOptions,
  PluginChartOptions,
  TooltipItem,
} from "chart.js";
import type { AnnotationOptions } from "chartjs-plugin-annotation";

import { typedKeys } from "@caret/util/objects";
import {
  createEffect,
  createSignal,
  For,
  JSXElement,
  Show,
  untrack,
} from "solid-js";
import { unwrap } from "solid-js/store";

import type { FaSolidIcon } from "#shared/types/font-awesome.d.ts";

import { getLastEventLog } from "#features/typing/state/event-log.ts";
import { ChartJs } from "#shared/components/common/ChartJs.tsx";
import { Fa } from "#shared/components/common/Fa.tsx";
import { getWordIndexesForSecond } from "#shared/engine/analysis.client.ts";
import { createDebouncedEffectOn } from "#shared/hooks/effects.ts";
import { getResultVisible } from "#shared/states/test.ts";
import { getTheme } from "#shared/states/theme.ts";
import { cn } from "#shared/utils/cn.ts";
import { blendTwoHexColors } from "#shared/utils/colors.ts";
import { applyReducedMotion } from "#shared/utils/misc.ts";

import { toggleResultChartLegend } from "../../runtime/result/chart-visibility";
import { resultState, type ResultChartLegendId } from "../../state/result";

type ResultChartType = Chart<"line" | "scatter", number[]>;
type ResultChartDatasetId = "wpm" | "raw" | "error" | "burst";

function dataset(
  chart: ResultChartType,
  id: ResultChartDatasetId,
): ChartDataset<"line" | "scatter", number[]> {
  const found = chart.data.datasets.find((x) => x.yAxisID === id);
  if (found === undefined) {
    throw new Error(`Result chart dataset ${id} not found`);
  }
  return found;
}

function scale(
  chart: ResultChartType,
  id: "x" | ResultChartDatasetId,
): CartesianScaleOptions {
  return chart.options.scales?.[id] as CartesianScaleOptions;
}

type LegendButton = {
  id: "scale" | ResultChartLegendId;
  text: string;
  icon?: FaSolidIcon;
  line?: "solid" | "dashed";
};

const legendButtons: LegendButton[] = [
  { id: "scale", text: "scale", icon: "fa-chart-line" },
  { id: "pbLine", text: "pb", icon: "fa-crown" },
  { id: "tagPbLine", text: "tag pb", icon: "fa-tag" },
  { id: "raw", text: "raw", line: "dashed" },
  { id: "burst", text: "burst", line: "solid" },
  { id: "errors", text: "errors", icon: "fa-times" },
];

function updateColors(chart: ResultChartType, colors: Theme): void {
  const gridcolor = colors.subAlt;

  for (const scaleKey of typedKeys(chart.scales)) {
    const scaleOption = chart.options.scales?.[scaleKey] as
      | CartesianScaleOptions
      | undefined;
    if (scaleOption === undefined) continue;
    scaleOption.grid.color = gridcolor;
    scaleOption.grid.tickColor = gridcolor;
    scaleOption.border.color = gridcolor;
    scaleOption.ticks.color = colors.sub;
    scaleOption.title.color = colors.sub;
  }

  const wpm = dataset(chart, "wpm");
  wpm.backgroundColor = "transparent";
  wpm.borderColor = colors.main;
  wpm.pointBackgroundColor = colors.main;
  wpm.pointBorderColor = colors.main;

  const raw = dataset(chart, "raw");
  raw.backgroundColor = "transparent";
  raw.borderColor = `${colors.main}99`;
  raw.pointBackgroundColor = `${colors.main}99`;
  raw.pointBorderColor = `${colors.main}99`;

  const error = dataset(chart, "error");
  error.backgroundColor = colors.error;
  error.borderColor = colors.error;
  error.pointBackgroundColor = colors.error;
  error.pointBorderColor = colors.error;

  const burst = dataset(chart, "burst");
  burst.backgroundColor = blendTwoHexColors(
    colors.subAlt,
    `${colors.subAlt}00`,
    0.5,
  );
  burst.borderColor = colors.sub;
  burst.pointBackgroundColor = colors.sub;
  burst.pointBorderColor = colors.sub;

  chart.update("resize");
}

export function ResultChart(props: {
  onHighlightWords: (first: number, last: number) => void;
  onHoverChange: (hovering: boolean) => void;
}): JSXElement {
  const [chart, setChart] = createSignal<ResultChartType>();
  let prevTi: TooltipItem<"line" | "scatter"> | undefined;

  const data: ChartData<"line" | "scatter", number[]> = {
    labels: [],
    datasets: [
      {
        clip: false,
        label: "wpm",
        data: [],
        borderColor: "rgba(125, 125, 125, 1)",
        borderWidth: 3,
        yAxisID: "wpm",
        order: 2,
        pointRadius: 1,
      },
      {
        clip: false,
        label: "raw",
        data: [],
        borderColor: "rgba(125, 125, 125, 1)",
        borderWidth: 2,
        yAxisID: "raw",
        borderDash: [8, 8],
        order: 3,
        pointRadius: 0,
      },
      {
        clip: false,
        label: "errors",
        data: [],
        borderColor: "rgba(255, 125, 125, 1)",
        pointBackgroundColor: "rgba(255, 125, 125, 1)",
        borderWidth: 2,
        order: 1,
        yAxisID: "error",
        type: "scatter",
        pointStyle: "crossRot",
        pointRadius: function (context): number {
          const index = context.dataIndex;
          const value = context.dataset.data[index] as number;
          return (value ?? 0) <= 0 ? 0 : 3;
        },
        pointHoverRadius: function (context): number {
          const index = context.dataIndex;
          const value = context.dataset.data[index] as number;
          return (value ?? 0) <= 0 ? 0 : 5;
        },
      },
      {
        clip: false,
        label: "burst",
        data: [],
        borderColor: "rgba(125, 125, 125, 1)",
        borderWidth: 3,
        yAxisID: "burst",
        order: 4,
        pointRadius: 1,
      },
    ],
  };

  const options: ChartOptions<"line" | "scatter"> = {
    responsive: true,
    maintainAspectRatio: false,
    onResize: (c, size) => {
      // phones: rotated axis titles and dense ticks eat the plot width
      if (size.width === 0) return;
      const narrow = size.width < 360;
      let changed = false;
      for (const key of ["wpm", "error"] as const) {
        const scale = c.options.scales?.[key] as
          | CartesianScaleOptions
          | undefined;
        if (scale === undefined) continue;
        const display = !narrow;
        if (scale.title.display !== display) {
          scale.title.display = display;
          changed = true;
        }
        const maxTicksLimit = narrow ? 4 : 11;
        if (scale.ticks.maxTicksLimit !== maxTicksLimit) {
          scale.ticks.maxTicksLimit = maxTicksLimit;
          changed = true;
        }
      }
      if (changed) c.update("none");
    },
    scales: {
      x: {
        axis: "x",
        ticks: {
          autoSkip: true,
          autoSkipPadding: 20,
        },
        display: true,
        title: {
          display: false,
          text: "Seconds",
        },
      },
      wpm: {
        axis: "y",
        display: true,
        title: {
          display: true,
          text: "Words per Minute",
        },
        beginAtZero: true,
        min: 0,
        ticks: {
          autoSkip: true,
          autoSkipPadding: 20,
        },
        grid: {
          display: true,
        },
      },
      raw: {
        axis: "y",
        display: false,
        title: {
          display: true,
          text: "Raw Words per Minute",
        },
        beginAtZero: true,
        min: 0,
        ticks: {
          autoSkip: true,
          autoSkipPadding: 20,
        },
        grid: {
          display: false,
        },
      },
      burst: {
        axis: "y",
        display: false,
        title: {
          display: true,
          text: "Burst Words per Minute",
        },
        beginAtZero: true,
        min: 0,
        ticks: {
          autoSkip: true,
          autoSkipPadding: 20,
        },
        grid: {
          display: false,
        },
      },
      error: {
        axis: "y",
        display: true,
        position: "right",
        title: {
          display: true,
          text: "Errors",
        },
        beginAtZero: true,
        ticks: {
          precision: 0,
          autoSkip: true,
          autoSkipPadding: 20,
        },
        grid: {
          display: false,
        },
      },
    },
    plugins: {
      annotation: {
        annotations: [],
      },
      tooltip: {
        animation: { duration: applyReducedMotion(250) },
        mode: "index",
        intersect: false,
        callbacks: {
          afterLabel: function (ti): string {
            if (prevTi === ti) return "";
            const eventLog = getLastEventLog();
            if (eventLog === null) return "";

            prevTi = ti;
            try {
              const keypressIndex = Math.round(parseFloat(ti.label)) - 1;
              const wordsToHighlight = getWordIndexesForSecond(
                eventLog,
                keypressIndex,
              );

              const unique = [...new Set(wordsToHighlight)];
              const firstHighlightWordIndex = unique[0];
              const lastHighlightWordIndex = unique.at(-1);
              if (
                firstHighlightWordIndex === undefined ||
                lastHighlightWordIndex === undefined
              ) {
                return "";
              }
              props.onHighlightWords(
                firstHighlightWordIndex,
                lastHighlightWordIndex,
              );
            } catch (error) {
              // Hover highlighting is best-effort; surface failures in dev only.
              if (import.meta.env.DEV) {
                console.debug("Result chart word highlight failed", error);
              }
            }
            return "";
          },
        },
      },
    },
  };

  createEffect(() => {
    const instance = chart();
    if (instance === undefined) return;
    // Track only revision and result visibility so multi-step updates never paint an intermediate frame.
    const _revision = resultState.chart.revision;
    // Every restart resets the chart. Showing the result reruns this effect, so
    // a hidden canvas never needs to draw.
    if (!getResultVisible()) return;

    untrack(() => {
      const state = resultState.chart;
      const visibility = resultState.chartLegend.visibility;

      instance.data.labels = [...state.labels];

      const wpm = dataset(instance, "wpm");
      wpm.data = [...state.wpm];
      wpm.label = state.wpmLabel;

      const raw = dataset(instance, "raw");
      raw.data = [...state.raw];
      raw.hidden = !visibility.raw;

      const burst = dataset(instance, "burst");
      burst.data = [...state.burst];
      burst.hidden = !visibility.burst;

      const error = dataset(instance, "error");
      error.data = [...state.errors];
      error.hidden = !visibility.errors;

      const wpmScale = scale(instance, "wpm");
      wpmScale.title.text = state.wpmAxisTitle;
      wpmScale.min = state.min;
      wpmScale.max = state.max;

      const rawScale = scale(instance, "raw");
      rawScale.min = state.min;
      rawScale.max = state.max;

      const burstScale = scale(instance, "burst");
      burstScale.min = state.min;
      burstScale.max = state.max;

      const errorScale = scale(instance, "error");
      if (state.errorMax !== undefined) {
        errorScale.max = state.errorMax;
      }

      ((instance.options as PluginChartOptions<"line" | "scatter">).plugins
        .annotation.annotations as AnnotationOptions<"line">[]) = unwrap(
        state.annotations,
      ).map((annotation) => ({ ...annotation }));

      if (state.updateMode === "resize") {
        instance.update("resize");
      } else {
        instance.update();
      }
      instance.resize();
    });
  });

  createDebouncedEffectOn(125, getTheme, (theme) => {
    const instance = chart();
    if (instance !== undefined) updateColors(instance, theme);
  });

  const isActive = (id: LegendButton["id"]): boolean =>
    id === "scale" || resultState.chartLegend.visibility[id];

  const isHidden = (id: LegendButton["id"]): boolean =>
    (id === "pbLine" && !resultState.chartLegend.pbLineVisible) ||
    (id === "tagPbLine" && !resultState.chartLegend.tagPbLineVisible);

  return (
    <div
      class={cn(
        "chart group/chart relative h-[200px] max-h-[200px] w-full [grid-area:chart] max-md:h-[min(15rem,70vw)] max-md:max-h-[min(15rem,70vw)]",
        resultState.noStress && "hidden",
      )}
    >
      <div class="chartLegend pointer-events-none absolute right-0 bottom-[-0.75em] flex cursor-pointer max-sm:flex-wrap max-sm:justify-end rounded bg-bg p-[0.25em] text-[0.75em] opacity-0 transition-[opacity] duration-125 ease-[ease] group-hover/chart:pointer-events-auto group-hover/chart:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
        <For each={legendButtons}>
          {(button) => (
            <button
              type="button"
              class={cn(
                "text inline-grid grid-cols-[auto_1fr] items-center px-[1em] py-[0.5em] text-sub line-through [--color:var(--sub-color)] hover:bg-sub-alt hover:text-text active:text-sub",
                isActive(button.id) && "active no-underline",
                isActive(button.id) &&
                  button.id === "raw" &&
                  "[--color:var(--main-color)]",
                isActive(button.id) &&
                  button.id === "errors" &&
                  "[--color:var(--error-color)]",
                isHidden(button.id) && "hidden",
              )}
              tabIndex={-1}
              data-id={button.id}
              onClick={() => toggleResultChartLegend(button.id)}
            >
              <Show when={button.icon}>
                {(icon) => (
                  <Fa icon={icon()} class="leading-0 text-(--color)" />
                )}
              </Show>
              <Show when={button.line}>
                {(line) => (
                  <div
                    class={cn(
                      "line pointer-events-none h-[0.25em] w-[1.5em] rounded-half bg-(--color) transition-[background] duration-125 ease-[ease]",
                      line() === "dashed" &&
                        "dashed bg-[linear-gradient(90deg,var(--color)_0%,var(--color)_40%,transparent_40%,transparent_60%,var(--color)_60%,var(--color)_100%)]",
                    )}
                  ></div>
                )}
              </Show>
              <div class="text pointer-events-none">{button.text}</div>
            </button>
          )}
        </For>
      </div>
      <ChartJs
        name="result"
        id="wpmChart"
        class="h-full"
        type="line"
        data={data}
        options={options}
        onChartInit={(c) => {
          updateColors(c, getTheme());
          setChart(c);
        }}
        onMouseEnter={() => props.onHoverChange(true)}
        onMouseLeave={() => props.onHoverChange(false)}
      />
    </div>
  );
}
