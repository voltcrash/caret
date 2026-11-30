import { onCleanup } from "solid-js";
import { createTypingOwned } from "../scope";
import { createAppStore, createAppSignal } from "#app/state.ts";
import type { AnnotationOptions } from "chartjs-plugin-annotation";

import { Language } from "@caret/schemas/languages";
import { TypingSpeedUnit } from "@caret/schemas/configs";
import type { WordsHistoryItem } from "../runtime/word-markup";
import { createEvent } from "#shared/hooks/createEvent.ts";
import type { ReplayWord } from "../replay-view";
import type { SupportsFlags } from "#shared/controllers/user-flag-controller.ts";

export type ResultCrownType =
  | "normal"
  | "ineligible"
  | "pending"
  | "error"
  | "warning";

type ResultStat = {
  text: string;
  // undefined = no hover label
  ariaLabel?: string;
};

export type ResultSpeedStats = {
  typingSpeedUnit: TypingSpeedUnit;
  wpm: ResultStat;
  raw: ResultStat;
  // balloonBreak = render the hover label on multiple lines
  acc: ResultStat & { balloonBreak: boolean };
};

export type ResultStats = ResultSpeedStats & {
  consistency: ResultStat;
  time: { text: string; afk: string; ariaLabel: string };
  characters: string;
  // lines, rendered joined with <br>
  testType: string[];
  // lines, group hidden when empty
  other: string[];
  // undefined = not a quote test, group hidden
  source: string | undefined;
};

export type ResultTag = {
  id: string;
  name: string;
  ariaLabel?: string;
  pb: boolean;
};

export type ResultChartLegendId =
  | "raw"
  | "burst"
  | "errors"
  | "pbLine"
  | "tagPbLine";

type ResultChartState = {
  labels: string[];
  wpmLabel: string;
  wpmAxisTitle: string;
  wpm: number[];
  raw: number[];
  burst: number[];
  errors: number[];
  min: number;
  max: number;
  errorMax: number | undefined;
  annotations: AnnotationOptions<"line">[];
  updateMode: "resize" | "default";
  revision: number;
};

// start = not started or finished
type ReplayPlayback = "start" | "playing" | "paused";

export type ResultState = {
  stats: ResultStats | undefined;
  crown: {
    visible: boolean;
    // kept when hidden, showErrorCrownIfNeeded checks the last type
    type: ResultCrownType;
    text: string;
    wide: boolean;
  };
  tags: {
    // user has any tags
    visible: boolean;
    items: ResultTag[];
    // set once the result is saved, enables editing
    savedResultId: string | undefined;
  };
  quote: {
    language: Language | undefined;
    id: string;
    favoriteVisible: boolean;
    favorite: boolean;
    rateVisible: boolean;
    rated: boolean;
    rating: string;
    reportVisible: boolean;
  };
  chart: ResultChartState;
  chartLegend: {
    // chart data toggled on, persisted in local storage
    visibility: Record<ResultChartLegendId, boolean>;
    pbLineVisible: boolean;
    tagPbLineVisible: boolean;
  };
  wordsHistory: {
    // empty = not loaded yet, loaded when first shown
    items: WordsHistoryItem[];
    visible: boolean;
    // for the next visibility change, 0 = instant
    slideDuration: number;
  };
  replay: {
    visible: boolean;
    // for the next visibility change, 0 = instant
    slideDuration: number;
    playback: ReplayPlayback;
    stats: string;
    words: ReplayWord[];
  };
  // test language direction/script, for words history and replay
  rightToLeft: boolean;
  joiningScript: boolean;
  timeToday: string;
  dailyLeaderboardRank: number | undefined;
  loginTip: boolean;
  retrySaving: boolean;
  // glarses mode, stats replaced by a check mark
  noStress: boolean;
};

export const [resultState, setResultState] = createAppStore<ResultState>({
  stats: undefined,
  crown: { visible: false, type: "normal", text: "", wide: false },
  tags: { visible: false, items: [], savedResultId: undefined },
  quote: {
    language: undefined,
    id: "",
    favoriteVisible: false,
    favorite: false,
    rateVisible: false,
    rated: false,
    rating: "",
    reportVisible: false,
  },
  chart: {
    labels: [],
    wpmLabel: "wpm",
    wpmAxisTitle: "Words per Minute",
    wpm: [],
    raw: [],
    burst: [],
    errors: [],
    min: 0,
    max: 0,
    errorMax: undefined,
    annotations: [],
    updateMode: "resize",
    revision: 0,
  },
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
  wordsHistory: {
    items: [],
    visible: false,
    slideDuration: 0,
  },
  replay: {
    visible: false,
    slideDuration: 0,
    playback: "start",
    stats: "0s",
    words: [],
  },
  rightToLeft: false,
  joiningScript: false,
  timeToday: "",
  dailyLeaderboardRank: undefined,
  loginTip: false,
  retrySaving: false,
  noStress: false,
});

export type ResultWordHighlightEvent =
  | { type: "highlight"; firstWordIndex: number; lastWordIndex: number }
  | { type: "hoverChart"; hovering: boolean };

// result chart hover -> words history highlight
export const resultWordHighlightEvent = createEvent<ResultWordHighlightEvent>();

export type ScreenshotWatermark = {
  date: string;
  user: { name: string; flags: SupportsFlags } | undefined;
};

// shown under the result while screenshotting
export const [getScreenshotWatermark, setScreenshotWatermark] =
  createAppSignal<ScreenshotWatermark>();

// set by Result once mounted; result.ts, test-ui and test-screenshot still
// show/hide, animate and measure these imperatively

export function bindResultScreenLoader(
  loader: () => Promise<void>,
): () => void {
  const state = resultRefs();
  state.screenLoader = loader;
  return () => {
    if (state.screenLoader === loader) state.screenLoader = undefined;
  };
}

export async function prepareResultScreen(): Promise<void> {
  const state = resultRefs();
  await state.screenLoader?.();
}

export async function waitForResultScreen(): Promise<void> {
  const state = resultRefs();
  if (state.resultElement !== undefined) return;
  await new Promise<void>((resolve) => state.screenWaiters.add(resolve));
}

export function setResultElements(
  result: HTMLDivElement,
  wrapper: HTMLDivElement,
): () => void {
  const state = resultRefs();
  state.resultElement = result;
  state.resultWrapperElement = wrapper;
  for (const resolve of state.screenWaiters) resolve();
  state.screenWaiters.clear();
  return () => {
    if (state.resultElement === result) {
      state.resultElement = undefined;
      state.resultWrapperElement = undefined;
    }
  };
}

// #result
export function getResultElement(): HTMLDivElement | undefined {
  const state = resultRefs();
  return state.resultElement;
}

// #result .wrapper, the screenshot area
export function getResultWrapperElement(): HTMLDivElement | undefined {
  const state = resultRefs();
  return state.resultWrapperElement;
}

const resultRefs = createTypingOwned(() => {
  const state = {
    resultElement: undefined as HTMLDivElement | undefined,
    resultWrapperElement: undefined as HTMLDivElement | undefined,
    screenLoader: undefined as (() => Promise<void>) | undefined,
    screenWaiters: new Set<() => void>(),
  };
  onCleanup(() => {
    for (const resolve of state.screenWaiters) resolve();
    state.screenWaiters.clear();
  });
  return state;
});
