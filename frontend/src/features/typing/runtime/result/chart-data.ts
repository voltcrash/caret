import { createAppOwned } from "#app/application.ts";
import { appObject } from "#app/state.ts";
import { captureTypingPresentation } from "../../scope";
import { applyFakeChartData } from "./fake-chart";
import { currentResult, resultAnnotations } from "./context";
import { peekConfig } from "#shared/config/store.ts";
import { showSuccessNotification } from "#shared/states/notifications.ts";
import * as Numbers from "@caret/util/numbers";
import * as Arrays from "#shared/utils/arrays.ts";
import { get as getTypingSpeedUnit } from "@caret/web-shared/typing-speed-units";
import { getActiveFunboxes } from "../funbox/list";
import { getTheme } from "#shared/states/theme.ts";
import { getResultVisible } from "#shared/states/test.ts";
import { getLastEventLog } from "#features/typing/state/event-log.ts";
import {
  getRawHistory,
  getTimerBoundaryLabels,
} from "#shared/engine/analysis.client.ts";
import { resultState, setResultState } from "../../state/result";

const chartOptions = appObject(
  createAppOwned(() => ({ smoothedBurst: true, fakeChartData: false })),
);

export function toggleSmoothedBurst(): void {
  chartOptions.smoothedBurst = !chartOptions.smoothedBurst;
  showSuccessNotification(chartOptions.smoothedBurst ? "on" : "off");
  if (getResultVisible()) {
    void updateChartData().then(() => {
      setResultState("chart", (chart) => ({
        ...chart,
        updateMode: "resize",
        revision: chart.revision + 1,
      }));
    });
  }
}

export function toggleUserFakeChartData(): void {
  chartOptions.fakeChartData = !chartOptions.fakeChartData;
  showSuccessNotification(chartOptions.fakeChartData ? "on" : "off");
  if (getResultVisible()) {
    void updateChartData().then(() => {
      setResultState("chart", (chart) => ({
        ...chart,
        updateMode: "resize",
        revision: chart.revision + 1,
      }));
    });
  }
}

export async function updateChartData(): Promise<void> {
  const lease = captureTypingPresentation();
  const { Chart } = await import("chart.js");
  if (!lease.isCurrent()) return;
  const eventLog = getLastEventLog();
  const { chartData } = currentResult();
  if (chartData === "toolong" || eventLog === null) {
    setResultState("chart", {
      wpm: [],
      raw: [],
      burst: [],
      errors: [],
    });
    return;
  }

  const typingSpeedUnit = getTypingSpeedUnit(peekConfig().typingSpeedUnit);

  const labels = getTimerBoundaryLabels(eventLog, false);

  const chartData1 = [
    ...chartData.wpm.map((a) => Numbers.roundTo2(typingSpeedUnit.fromWpm(a))),
  ];

  const chartData2 = getRawHistory(eventLog).map((a) =>
    Numbers.roundTo2(typingSpeedUnit.fromWpm(a)),
  );

  const valueWindow = Math.max(...chartData.burst) * 0.25;
  let smoothedBurst = Arrays.smoothWithValueWindow(
    chartData.burst,
    1,
    chartOptions.smoothedBurst ? valueWindow : 0,
  );

  const chartData3 = [
    ...smoothedBurst.map((a) => Numbers.roundTo2(typingSpeedUnit.fromWpm(a))),
  ];

  const subcolor = getTheme().sub;

  if (peekConfig().funbox.length > 0) {
    let content = "";
    for (const fb of getActiveFunboxes()) {
      content += fb.name;
      if (fb.functions?.getResultContent) {
        content += `(${fb.functions.getResultContent()})`;
      }
      content += " ";
    }
    content = content.trimEnd();
    resultAnnotations().push({
      display: true,
      id: "funbox-label",
      type: "line",
      scaleID: "wpm",
      value: resultState.chart.min,
      borderColor: "transparent",
      borderWidth: 1,
      borderDash: [2, 2],
      label: {
        backgroundColor: "transparent",
        font: {
          family: peekConfig().fontFamily.replace(/_/g, " "),
          size: 11,
          style: "normal",
          weight: Chart.defaults.font.weight,
          lineHeight: Chart.defaults.font.lineHeight as number,
        },
        color: subcolor,
        padding: 3,
        borderRadius: 3,
        position: "start",
        display: true,
        content: `${content}`,
      },
    });
  }

  setResultState("chart", {
    labels,
    wpmLabel: peekConfig().typingSpeedUnit,
    wpmAxisTitle: typingSpeedUnit.fullUnitString,
    wpm: chartData1,
    raw: chartData2,
    burst: chartData3,
    errors: [...chartData.err],
    errorMax: Math.max(...chartData.err),
  });

  if (chartOptions.fakeChartData) {
    applyFakeChartData();
  }
}
