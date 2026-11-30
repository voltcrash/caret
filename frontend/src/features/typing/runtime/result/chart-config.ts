import { captureTypingPresentation } from "../../scope";
import { updateResultChartDataVisibility } from "./chart-visibility";
import { updateChartPBLine } from "./chart-pb";
import { updateChartData } from "./chart-data";
import {
  updateMinMaxChartValues,
  applyMinMaxChartValues,
} from "./chart-bounds";
import { getEventLogAccuracy } from "./accuracy";
import {
  currentResult,
  resultAnnotations,
  resetResultAnnotations,
} from "./context";
import { configEvent } from "#shared/events/config.ts";
import { getResultVisible } from "#shared/states/test.ts";
import { setResultState } from "../../state/result";
import { buildSpeedStats } from "./view-model";

export function subscribeResultConfigChanges(): void {
  configEvent.useListener(async ({ key }) => {
    const lease = captureTypingPresentation();
    if (
      ["typingSpeedUnit", "startGraphsAtZero"].includes(key) &&
      getResultVisible()
    ) {
      resetResultAnnotations();

      setResultState(
        "stats",
        (stats) =>
          stats && {
            ...stats,
            ...buildSpeedStats(currentResult(), getEventLogAccuracy()),
          },
      );
      await updateChartData();
      if (!lease.isCurrent()) return;
      await updateChartPBLine();
      if (!lease.isCurrent()) return;
      updateResultChartDataVisibility();
      updateMinMaxChartValues();
      applyMinMaxChartValues();

      setResultState("chart", (chart) => ({
        ...chart,
        annotations: [...resultAnnotations()],
        updateMode: "default",
        revision: chart.revision + 1,
      }));
    }
  });
}
