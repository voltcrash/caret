import type { EventLog } from "@caret/typing-engine/text";

import { JSXElement, Show, createSignal, onCleanup } from "solid-js";

import { getLastEventLog } from "#features/typing/state/event-log.ts";
import { AnimatedModal } from "#shared/components/common/animated-modal/AnimatedModal.tsx";
import { Button } from "#shared/components/common/Button.tsx";
import { getInspection } from "#shared/engine/analysis.client.ts";
import { getBrowserAudit } from "#shared/engine/audit.client.ts";
import { getBrowserEngine } from "#shared/engine/owner.client.ts";
import { hideModal } from "#shared/states/modals.ts";

import {
  getError,
  getEventLog,
  getRaw,
  getStage,
  resetEventLogViewer,
  setError,
  setEventLog,
  setRaw,
  setStage,
} from "../state/event-log-viewer";
import { parseContext } from "./event-log-viewer/event-log";
import { PreviewContent } from "./event-log-viewer/PreviewContent";

export function EventLogViewerModal(): JSXElement {
  const stage = getStage;
  const raw = getRaw;
  const ctx = getEventLog;
  const err = getError;

  const [loading, setLoading] = createSignal(false);
  let generation = 0;
  onCleanup(() => {
    generation++;
  });
  const loadFrom = async (json: string): Promise<void> => {
    const current = ++generation;
    setLoading(true);
    try {
      const parsed = parseContext(json);
      // timing statistics come from the separate audit module
      await Promise.all([getBrowserEngine().load(), getBrowserAudit().load()]);
      if (generation !== current) return;
      getInspection(parsed);
      setEventLog(parsed);
      setError(null);
      setStage("preview");
    } catch (e) {
      if (generation !== current) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (generation === current) setLoading(false);
    }
  };

  const onShow = (): void => {
    void loadFrom(raw());
  };

  const onLoadLatest = (): void => {
    const log = getLastEventLog();
    if (log === null) {
      setError("No event log available - complete a test first");
      return;
    }
    const json = JSON.stringify(log);
    setRaw(json);
    void loadFrom(json);
  };

  return (
    <AnimatedModal
      id="EventLogViewer"
      title="Event Log Viewer"
      modalClass="max-w-full h-full flex flex-col overflow-hidden"
      // deliberately no beforeShow reset. AnimatedModal re-runs its visibility
      // effect whenever it mounts, and a hot reload remounts it while the modal
      // store still says open - so a reset hook here wipes the loaded log on
      // every save, which is the exact thing the separate state module exists
      // to prevent. clearing is an explicit button instead
    >
      <Show when={stage() === "input"}>
        <div class="flex flex-col gap-4">
          <textarea
            aria-label="Event log JSON"
            class="bg-bg-secondary h-64 w-full rounded p-2 font-mono text-xs text-text"
            placeholder='{"version": 1, "events": [...], "context": {...}}'
            value={raw()}
            onInput={(e) => setRaw(e.currentTarget.value)}
            autocomplete="off"
          ></textarea>
          <Show when={err()}>
            <div class="text-sm text-error">{err()}</div>
          </Show>
          <div class="flex justify-end gap-2">
            <Button
              variant="button"
              onClick={onLoadLatest}
              fa={{ icon: "fa-download" }}
              text="Load latest data"
              balloon={{ text: "Load the event log from the last test" }}
            />
            <Button
              variant="button"
              onClick={() => {
                generation++;
                setLoading(false);
                resetEventLogViewer();
              }}
              fa={{ icon: "fa-trash" }}
              text="Clear"
              balloon={{
                text: "Throw away the loaded log, marks and video. State is kept across closing the modal and across hot reloads, so this is the only thing that clears it.",
              }}
            />
            <Button
              variant="button"
              onClick={() => hideModal("EventLogViewer")}
              text="Cancel"
            />
            <Button
              variant="button"
              onClick={onShow}
              disabled={loading()}
              text={loading() ? "Loading" : "Show"}
            />
          </div>
        </div>
      </Show>
      <Show when={stage() === "preview" && ctx() !== null}>
        <PreviewContent
          ctx={ctx() as EventLog}
          onBack={() => setStage("input")}
        />
      </Show>
    </AnimatedModal>
  );
}
