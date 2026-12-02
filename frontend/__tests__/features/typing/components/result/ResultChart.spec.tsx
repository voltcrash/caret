import type { ChartOptions } from "chart.js";

import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  toggleResultChartLegend: vi.fn(),
  getWordIndexesForSecond: vi.fn(),
  options: undefined as ChartOptions<"line" | "scatter"> | undefined,
  chart: {
    id: "chart",
    scales: {},
    data: {
      labels: [] as string[],
      datasets: [
        { yAxisID: "wpm", data: [] as number[], label: "wpm", hidden: false },
        { yAxisID: "raw", data: [] as number[], hidden: false },
        { yAxisID: "error", data: [] as number[], hidden: false },
        { yAxisID: "burst", data: [] as number[], hidden: false },
      ],
    },
    options: {
      scales: {
        wpm: { title: { text: "" }, min: 0, max: 0 },
        raw: { min: 0, max: 0 },
        burst: { min: 0, max: 0 },
        error: { max: undefined as number | undefined },
      },
      plugins: { annotation: { annotations: [] as unknown[] } },
    },
    update: vi.fn(),
    resize: vi.fn(),
  },
}));

vi.mock(
  "../../../../../src/features/typing/runtime/result/chart-visibility",
  () => ({
    toggleResultChartLegend: mocks.toggleResultChartLegend,
  }),
);
vi.mock("../../../../../src/ts/engine/analysis.client", () => ({
  getWordIndexesForSecond: mocks.getWordIndexesForSecond,
}));
vi.mock("../../../../../src/ts/states/test", () => ({
  getResultVisible: () => false,
}));
vi.mock(
  "../../../../../src/features/typing/state/event-log",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../../../../src/features/typing/state/event-log")
    >()),
    getLastEventLog: () => [],
  }),
);
vi.mock("../../../../../src/ts/components/common/ChartJs", () => ({
  ChartJs: (props: {
    id: string;
    options: ChartOptions<"line" | "scatter">;
    onChartInit: (chart: unknown) => void;
    onMouseEnter: () => void;
    onMouseLeave: () => void;
  }) => {
    mocks.options = props.options;
    props.onChartInit(mocks.chart);
    return (
      <canvas
        id={props.id}
        onMouseEnter={() => props.onMouseEnter()}
        onMouseLeave={() => props.onMouseLeave()}
      />
    );
  },
}));

import { ResultChart } from "../../../../../src/features/typing/components/result/ResultChart";
import { setResultState } from "../../../../../src/features/typing/state/result";

const onHighlightWords = vi.fn();
const onHoverChange = vi.fn();

function renderChart(): HTMLElement {
  const { container } = render(() => (
    <ResultChart
      onHighlightWords={onHighlightWords}
      onHoverChange={onHoverChange}
    />
  ));
  return container;
}

const button = (container: HTMLElement, id: string): HTMLElement =>
  container.querySelector(
    `.chartLegend button[data-id="${id}"]`,
  ) as HTMLElement;

describe("ResultChart", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    setResultState({
      noStress: false,
      chartLegend: {
        visibility: {
          raw: false,
          burst: false,
          errors: false,
          pbLine: false,
          tagPbLine: false,
        },
        pbLineVisible: true,
        tagPbLineVisible: true,
      },
    });
  });

  it("syncs chart datasets and bounds declaratively only when revision commits", () => {
    renderChart();
    mocks.chart.update.mockClear();
    // Intermediate writes before revision bumps must not redraw mid-update.
    setResultState("chart", {
      labels: ["1", "2"],
      wpmLabel: "wpm",
      wpmAxisTitle: "Words per Minute",
      wpm: [90, 100],
      raw: [95, 105],
      burst: [110, 115],
      errors: [0, 1],
      min: 0,
      max: 120,
      errorMax: 1,
      annotations: [],
      updateMode: "resize",
    });
    expect(mocks.chart.update).not.toHaveBeenCalled();

    setResultState("chart", "revision", (r) => r + 1);
    expect(mocks.chart.data.labels).toEqual(["1", "2"]);
    expect(mocks.chart.data.datasets[0]?.data).toEqual([90, 100]);
    expect(mocks.chart.options.scales.wpm.max).toBe(120);
    expect(mocks.chart.update).toHaveBeenCalledExactlyOnceWith("resize");

    mocks.chart.update.mockClear();
    setResultState("chart", (chart) => ({
      ...chart,
      updateMode: "default",
      revision: chart.revision + 1,
    }));
    expect(mocks.chart.update).toHaveBeenCalledExactlyOnceWith();
  });

  it("renders legend state from the store", () => {
    const container = renderChart();
    expect(button(container, "scale")).toHaveClass("active");
    expect(button(container, "raw")).not.toHaveClass("active");

    setResultState("chartLegend", {
      visibility: {
        raw: true,
        burst: false,
        errors: true,
        pbLine: true,
        tagPbLine: false,
      },
      pbLineVisible: true,
      tagPbLineVisible: false,
    });

    expect(button(container, "raw")).toHaveClass("active");
    expect(button(container, "burst")).not.toHaveClass("active");
    expect(button(container, "errors")).toHaveClass("active");
    expect(button(container, "pbLine")).not.toHaveClass("hidden");
    expect(button(container, "tagPbLine")).toHaveClass("hidden");
  });

  it("toggles legend items", () => {
    const container = renderChart();
    fireEvent.click(button(container, "burst"));
    expect(mocks.toggleResultChartLegend).toHaveBeenCalledWith("burst");
    fireEvent.click(button(container, "scale"));
    expect(mocks.toggleResultChartLegend).toHaveBeenCalledWith("scale");
  });

  it("is hidden in no stress mode", () => {
    const container = renderChart();
    expect(container.querySelector(".chart")).not.toHaveClass("hidden");
    setResultState("noStress", true);
    expect(container.querySelector(".chart")).toHaveClass("hidden");
  });

  it("reports chart hover", () => {
    const container = renderChart();
    const canvas = container.querySelector("#wpmChart") as HTMLElement;
    fireEvent.mouseEnter(canvas);
    expect(onHoverChange).toHaveBeenLastCalledWith(true);
    fireEvent.mouseLeave(canvas);
    expect(onHoverChange).toHaveBeenLastCalledWith(false);
  });

  it("highlights words for the hovered second", () => {
    renderChart();
    mocks.getWordIndexesForSecond.mockReturnValue([3, 3, 4, 6]);

    const afterLabel = mocks.options?.plugins?.tooltip?.callbacks
      ?.afterLabel as (ti: unknown) => string;
    expect(afterLabel({ label: "2" })).toBe("");

    expect(mocks.getWordIndexesForSecond).toHaveBeenCalledWith([], 1);
    expect(onHighlightWords).toHaveBeenCalledWith(3, 6);
  });
});
