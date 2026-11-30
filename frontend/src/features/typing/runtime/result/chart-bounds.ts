import { createAppOwned } from "#app/application.ts";
import { appObject } from "#app/state.ts";
import { resultAnnotations } from "./context";
import { peekConfig } from "#shared/config/store.ts";
import { get as getTypingSpeedUnit } from "@caret/web-shared/typing-speed-units";
import { resultState, setResultState } from "../../state/result";

const bounds = appObject(createAppOwned(() => ({ min: 0, max: 0 })));

export function updateMinMaxChartValues(): void {
  const values: number[] = [...resultState.chart.wpm];
  const { visibility } = resultState.chartLegend;

  if (visibility.burst) {
    values.push(...resultState.chart.burst);
  }
  if (visibility.raw) {
    values.push(...resultState.chart.raw);
  }

  bounds.max = Math.max(...values);

  let maxAnnotation: null | number = null;
  for (const annotation of resultAnnotations()) {
    if ((annotation.display ?? false) === false) continue;
    if (annotation.value === undefined) continue;
    if (
      maxAnnotation === null ||
      parseFloat(annotation.value as string) > maxAnnotation
    ) {
      maxAnnotation = parseFloat(annotation.value as string);
    }
  }

  if (maxAnnotation !== null) {
    const typingSpeedUnit = getTypingSpeedUnit(peekConfig().typingSpeedUnit);
    const lpbRange = typingSpeedUnit.fromWpm(20);
    if (
      bounds.max >= maxAnnotation - lpbRange &&
      bounds.max <= maxAnnotation + lpbRange
    ) {
      bounds.max = Math.round(maxAnnotation + lpbRange);
    }
  }

  bounds.max = Math.ceil(bounds.max / 10) * 10;

  bounds.min = 0;

  if (!peekConfig().startGraphsAtZero) {
    bounds.min = Math.min(...values);

    // Round down to nearest multiple of 10
    bounds.min = Math.floor(bounds.min / 10) * 10;
  }
}

export function applyMinMaxChartValues(): void {
  setResultState("chart", {
    min: bounds.min,
    max: bounds.max,
  });
}
export function setMaxChartValue(value: number): void {
  bounds.max = value;
}
