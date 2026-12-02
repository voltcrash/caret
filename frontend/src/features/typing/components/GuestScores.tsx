import { useQuery } from "@tanstack/solid-query";
import { createMemo, For, Show } from "solid-js";

import { isStartupFinished } from "#app/startup.ts";
import { getConfig } from "#shared/config/store.ts";
import { sessionOptions } from "#shared/session/session.ts";
import { getFormatting, isAuthenticated } from "#shared/states/core.ts";
import { getResultVisible, isTestActive } from "#shared/states/test.ts";

import { getGuestScores } from "../history/guest-scores.client";

export function GuestScores() {
  const session = useQuery(() => ({
    ...sessionOptions(),
    enabled: isStartupFinished(),
  }));
  const length = () => {
    if (getConfig.mode === "time") return getConfig.time;
    if (getConfig.mode === "words") return getConfig.words;
    return undefined;
  };
  const label = () => {
    if (getConfig.mode === "time") return `${getConfig.time || "∞"}s`;
    if (getConfig.mode === "words") return `${getConfig.words || "∞"} words`;
    return getConfig.mode;
  };
  const scores = createMemo(() =>
    session.isSuccess && session.data.user === null && !isAuthenticated()
      ? getGuestScores().filter(
          (score) =>
            score.mode === getConfig.mode &&
            (length() === undefined || score.mode2 === String(length())),
        )
      : [],
  );

  return (
    <Show when={!isTestActive() && !getResultVisible() && scores().length > 0}>
      <details class="mx-auto my-4 w-fit self-start text-sm text-sub">
        <summary class="cursor-pointer hover:text-text">
          Recent guest scores · {label()}
        </summary>
        <table class="mt-2 w-full text-right text-text tabular-nums">
          <caption class="pb-2 text-sub">On this device · newest first</caption>
          <thead>
            <tr>
              <th class="text-left">Date</th>
              <th class="px-4">{getConfig.typingSpeedUnit}</th>
              <th>Accuracy</th>
            </tr>
          </thead>
          <tbody>
            <For each={scores()}>
              {(score) => (
                <tr>
                  <td class="text-left">
                    {new Date(score.timestamp).toLocaleString()}
                  </td>
                  <td class="px-4">{getFormatting().typingSpeed(score.wpm)}</td>
                  <td>{getFormatting().accuracy(score.acc)}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </details>
    </Show>
  );
}
