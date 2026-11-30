import { createAppSignal } from "#app/state.ts";
import { EventLog } from "@caret/typing-engine/text";

export const [getLastEventLog, setLastEventLog] =
  createAppSignal<EventLog | null>(null);
