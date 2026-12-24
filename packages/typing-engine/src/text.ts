import type { Text } from "../generated/types/Text";
import type { Event } from "../generated/types/Event";
import type { Log } from "../generated/types/Log";
import type { JsonValue } from "../generated/types/serde_json/JsonValue";
import generatedVersions from "../generated/versions.json" with { type: "json" };

export const EVENT_LOG_VERSION: number = generatedVersions.eventLog;

export function encodeText(value: string): Text {
  const units: Text = [];
  for (let index = 0; index < value.length; index++) {
    units.push(value.charCodeAt(index));
  }
  return units;
}
export function decodeText(units: Text): string {
  if (
    !units.every(
      (unit) => Number.isInteger(unit) && unit >= 0 && unit <= 0xffff,
    )
  ) {
    throw new RangeError("Invalid UTF-16 code unit");
  }
  // Words and keystrokes are short; only long text needs argument-sized chunks.
  if (units.length <= 4096) return String.fromCharCode(...units);
  let value = "";
  for (let index = 0; index < units.length; index += 4096) {
    value += String.fromCharCode(...units.slice(index, index + 4096));
  }
  return value;
}
export type WebContext = Omit<Log["context"], "targetWords"> & {
  targetWords: string[];
};
type WebData<D> = D extends unknown
  ? { [K in keyof D]: D[K] extends Text ? string : D[K] }
  : never;
type DecodedEvent<E extends Event> = E extends Event
  ? Omit<E, "data"> & { data: WebData<E["data"]> }
  : never;
export type WebEvent = DecodedEvent<Event>;
export type TestEventNoMs = WebEvent;
export type InputEventNoMs = Extract<WebEvent, { type: "input" }>;
export type TestEventType = WebEvent["type"];
export type TestEventData = WebEvent["data"];
export type TransportEvent = { type: string; testMs: number; data: JsonValue };
export type WebLog = {
  version: number;
  context: WebContext;
  events: TransportEvent[];
};
export type EventLog = {
  version: number;
  context: WebContext;
  events: WebEvent[];
};

function fields(
  data: JsonValue,
  transform: (text: JsonValue) => JsonValue,
): JsonValue {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return data;
  }
  const copy = { ...data };
  for (const key of ["inputValue", "data"]) {
    const value = copy[key];
    if (value !== undefined) copy[key] = transform(value);
  }
  return copy;
}
/** Mechanical v1/v2 conversion; Rust validates event shapes at the host boundary.
 * Text never passes through Rust String. */
export function toEngineEvent(event: TransportEvent | WebEvent): Event {
  return {
    ...event,
    data: fields(event.data, (value) =>
      typeof value === "string" ? encodeText(value) : value,
    ),
  } as Event;
}
export function toWebEvent(event: Event): WebEvent {
  return {
    ...event,
    data: fields(event.data, (value) =>
      Array.isArray(value) ? decodeText(value as Text) : value,
    ),
  } as WebEvent;
}
export function toEngineLog(log: WebLog | EventLog): Log {
  return {
    ...log,
    context: {
      ...log.context,
      targetWords: log.context.targetWords.map(encodeText),
    },
    events: log.events.map(toEngineEvent),
  };
}
export function toWebLog(log: Log): EventLog {
  return {
    ...log,
    context: {
      ...log.context,
      targetWords: log.context.targetWords.map(decodeText),
    },
    events: log.events.map(toWebEvent),
  };
}
