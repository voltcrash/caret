import { createAppMemo } from "../../app/application";
import { createAppSignal } from "../../app/state";
import { onCleanup } from "solid-js";

import {
  scoreSettingSearch,
  SettingSearchIndex,
  tokenizeSettingsSearch,
} from "../../ts/utils/settings-search";
import { SettingsSection } from "./sections-state";

// the current settings filter query, shared between the search input and the
// settings/sections that hide themselves when they don't match
export const [getSettingsSearch, setSettingsSearch] = createAppSignal("");

// Memoized so rows depending on it rerun only when a search starts or ends.
export const isSettingsSearchActive = createAppMemo(
  () => getSettingsSearch().trim() !== "",
);

type Searchable = {
  // Undefined while no search is active.
  index: () => SettingSearchIndex | undefined;
  section?: SettingsSection;
};

// Only mounted settings participate; conditional controls register on mount.
const [getSearchables, setSearchables] = createAppSignal<Set<Searchable>>(
  new Set(),
  {
    equals: false,
  },
);

export function registerSearchable(
  index: () => SettingSearchIndex | undefined,
  section?: SettingsSection,
): void {
  const searchable: Searchable = { index, section };
  setSearchables((s) => s.add(searchable));
  onCleanup(() =>
    setSearchables((s) => {
      s.delete(searchable);
      return s;
    }),
  );
}

export const getSettingsSearchTokens = createAppMemo(() =>
  tokenizeSettingsSearch(getSettingsSearch()),
);

// Score once per query, sharing the same matches between rows and sidebar counts.
const getMatchingSettings = createAppMemo(() => {
  const tokens = getSettingsSearchTokens();
  const scores = new Map<SettingSearchIndex, number>();
  let best = 0;
  if (tokens.length > 0) {
    for (const { index } of getSearchables()) {
      const setting = index();
      if (setting === undefined) continue;
      const score = scoreSettingSearch(setting, tokens);
      scores.set(setting, score);
      best = Math.max(best, score);
    }
  }
  return new Set(
    [...scores]
      .filter(([, score]) => score > 0 && score === best)
      .map(([setting]) => setting),
  );
});

export function settingMatchesSearch(
  index: SettingSearchIndex | undefined,
): boolean {
  return (
    !isSettingsSearchActive() ||
    (index !== undefined && getMatchingSettings().has(index))
  );
}

// how many settings in each section match the active search
export const getSearchMatchCounts = createAppMemo(() => {
  const counts: Partial<Record<SettingsSection, number>> = {};
  if (!isSettingsSearchActive()) return counts;
  const matches = getMatchingSettings();
  for (const { index, section } of getSearchables()) {
    const setting = index();
    if (section === undefined || setting === undefined) continue;
    if (!matches.has(setting)) continue;
    counts[section] = (counts[section] ?? 0) + 1;
  }
  return counts;
});
