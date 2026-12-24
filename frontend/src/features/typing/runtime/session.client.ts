import { onCleanup } from "solid-js";
import { createAppOwned } from "#app/application.ts";
import { getBrowserEngine } from "#shared/engine/owner.client.ts";
import { EngineFailure } from "@caret/typing-engine/failure";
import { getTypingLifecycle } from "#features/typing/state/test-lifecycle/controller.ts";
import { isUpdateReserved } from "#app/update-safety.ts";
import {
  engineConfigMatches,
  projectEngineConfig,
} from "@caret/typing-engine/config";
import {
  decodeText,
  encodeText,
  toEngineEvent,
  toEngineLog,
  toWebEvent,
  toWebLog,
} from "@caret/typing-engine/text";
import type {
  EventLog,
  WebLog,
  WebEvent,
  TransportEvent,
} from "@caret/typing-engine/text";
import type {
  Command,
  Update,
  Query,
  Response,
  Config,
  PaceCommand,
  PaceUpdate,
  Snapshot,
  BrowserSession,
  LiveMetrics,
  InsertionLayout,
  RestartOptions,
} from "@caret/typing-engine/browser.client";
import { peekConfig } from "#shared/config/store.ts";
import * as CustomText from "./content/custom-text";
import type { CompletedEvent } from "@caret/schemas/results";

type NativeCompletion = Extract<Query, { op: "completed" }>["context"];
type CompletedEventContext = Omit<
  NativeCompletion,
  "config" | "client" | "offline" | "customText"
> & {
  config: Partial<Config>;
  client?: NativeCompletion["client"];
  offline?: boolean;
  customText?: NativeCompletion["customText"];
};
type ReplayStep = Omit<
  Extract<Response, { op: "replay" }>["steps"][number],
  "value"
> & { value?: string | number };
type NativeState = Update["state"];
type Live = LiveMetrics;
type Tick = {
  now: number;
  timer: number;
  drift?: number;
  catchup?: boolean;
} & Pick<Live, "wpm" | "raw" | "acc" | "seconds">;
export type SessionEvents = {
  tick: Tick;
  drift: { now: number; drift: number };
  finish: { reason?: string };
};
type Projection = (
  update: Update,
  command: Command,
  events: WebEvent[],
) => void;

/** Host projection/scheduling only: Rust retains every typing decision and score. */
export const getEngineSession = createAppOwned(() => {
  const owner = getBrowserEngine();
  const listeners: {
    [K in keyof SessionEvents]: Set<(event: SessionEvents[K]) => void>;
  } = {
    tick: new Set(),
    drift: new Set(),
    finish: new Set(),
  };
  const projections = new Set<Projection>();
  const inputs = new Map<number, string>();
  let state: NativeState | undefined;
  let metadata: Update["metadata"];
  /** Last engine settings sent; compared per command without serializing. */
  let configuration: Config | undefined;
  /** Last custom limit sent; compared by field instead of serializing. */
  let limitConfiguration: { mode: string; value: number } | undefined;
  /** Word bound the engine holds; undefined after errors or before `attach`. */
  let earliestVisibleWord: number | undefined;
  let lastTick = 0;
  let running = false;
  let monitorRenderDrift = true;
  type Completion =
    | { phase: "open" }
    | {
        phase: "pending";
        reason?: string;
        clock?: { now: number; date: number };
      }
    | { phase: "ended"; reason?: string };
  let completion: Completion = { phase: "open" };
  const finishReason = (): string | undefined =>
    completion.phase === "open" ? undefined : completion.reason;
  let pace: PaceUpdate = { position: null, stepEnd: 0, lastWpm: 0 };
  let failure: EngineFailure | undefined;
  const live = (): BrowserSession => {
    if (failure !== undefined) throw failure;
    const session = owner.session();
    if (session === undefined) {
      throw new Error("Typing session is not prepared");
    }
    return session;
  };
  const emit = <K extends keyof SessionEvents>(
    kind: K,
    event: SessionEvents[K],
  ): void => {
    for (const listener of listeners[kind]) listener(event);
  };
  const consume = (update: Update, command: Command): Update => {
    const generation = owner.generation();
    state = update.state;
    if (update.metadata !== undefined) metadata = update.metadata;
    const events = update.events.map(toWebEvent);
    if (command.op === "reset") {
      inputs.clear();
      lastTick = 0;
      running = false;
      completion = { phase: "open" };
    }
    for (const event of events) {
      if (event.type === "input") {
        inputs.set(event.data.wordIndex, event.data.inputValue);
        if (
          "clearedNextWord" in event.data &&
          event.data.clearedNextWord === true
        ) {
          inputs.delete(event.data.wordIndex + 1);
        }
      }
      if (event.type === "timer" && event.data.event === "step") {
        lastTick = event.data.timer;
      }
    }
    // Present the complete atomic command before finish side effects can replace it.
    for (const project of projections) project(update, command, events);
    if (owner.generation() !== generation) return update;
    if (update.drift !== undefined) {
      emit("drift", { now: command.now, drift: update.drift });
    }
    for (const event of events) {
      if (event.type === "timer" && event.data.event === "step") {
        emit("tick", {
          ...event.data,
          ...live().liveStats(command.now),
          now: command.now,
        });
      }
    }
    if (update.finish !== undefined && completion.phase === "open") {
      const clock =
        command.op === "advance" ||
        command.op === "finish" ||
        command.op === "bailout"
          ? { now: command.now, date: command.date }
          : undefined;
      const reason = update.finish.reason ?? undefined;
      completion = { phase: "pending", reason, clock };
      running = false;
      emit("finish", { reason });
    }
    if (state.ended) {
      running = false;
      completion = { phase: "ended", reason: state.reason ?? finishReason() };
    }
    return update;
  };
  const synchronize = (now: number): void => {
    const mutable = peekConfig();
    if (
      configuration === undefined ||
      !engineConfigMatches(configuration, mutable)
    ) {
      const config = projectEngineConfig(mutable);
      const input: Command = { op: "configure", config, now };
      consume(live().command(input), input);
      configuration = config;
    }
    if (configuration.mode === "custom") {
      const limit = CustomText.getLimit();
      if (
        limitConfiguration?.mode !== limit.mode ||
        limitConfiguration.value !== limit.value
      ) {
        const input: Command = {
          op: "customLimit",
          now,
          mode: limit.mode,
          value: limit.value,
        };
        consume(live().command(input), input);
        limitConfiguration = limit;
      }
    }
  };
  const command = (input: Command): Update => {
    try {
      if (
        isUpdateReserved() &&
        (input.op === "insert" || input.op === "start")
      ) {
        earliestVisibleWord = 0;
        return live().command({
          op: "view",
          now: input.now,
          earliestVisibleWord: null,
          deferAutomatic: null,
        });
      }
      if (input.op !== "configure" && input.op !== "reset") {
        synchronize(input.now);
      }
      const native = live().command(input);
      if (input.op === "view") {
        earliestVisibleWord = input.earliestVisibleWord ?? 0;
      } else if (input.op === "reset") {
        earliestVisibleWord = 0;
      }
      const update = consume(native, input);
      if (input.op === "configure") configuration = input.config;
      return update;
    } catch (error) {
      earliestVisibleWord = undefined;
      if (error instanceof EngineFailure && error.code === "internal") {
        running = false;
        failure = error;
        owner.fail(error);
        getTypingLifecycle().send({ type: "FATAL", error });
      }
      throw error;
    }
  };
  const paceCommand = (input: PaceCommand): PaceUpdate => {
    synchronize(performance.now());
    pace = live().pace(input);
    return pace;
  };
  onCleanup(() => {
    running = false;
    state = undefined;
    metadata = undefined;
    projections.clear();
    for (const group of Object.values(listeners)) group.clear();
    inputs.clear();
  });
  return {
    command,
    restartPolicy: (options: Partial<RestartOptions> = {}) => {
      synchronize(performance.now());
      return live().restartPolicy(options);
    },
    preflight: (data: string, layout: Partial<InsertionLayout> = {}) => {
      synchronize(performance.now());
      return live().preflight(encodeText(data), layout);
    },
    canDelete: (): boolean => {
      synchronize(performance.now());
      return live().canDelete();
    },
    wordBurst: (index: number, now: number): number =>
      live().wordBurst(index, now),
    /** Called once after owner.createPreparedSession, before input is enabled. */
    attach: (): Snapshot => {
      const snapshot = live().snapshot();
      earliestVisibleWord = undefined;
      state = snapshot.state;
      metadata = {
        allWordsGenerated: snapshot.allWordsGenerated,
        hasTab: snapshot.hasTab,
        hasNewline: snapshot.hasNewline,
      };
      inputs.clear();
      lastTick = 0;
      running = false;
      completion = { phase: "open" };
      configuration = projectEngineConfig(peekConfig());
      limitConfiguration = CustomText.getLimit();
      paceCommand({ op: "reset", wpm: null });
      command({
        op: "view",
        now: performance.now(),
        earliestVisibleWord: 0,
        deferAutomatic: true,
        deferFinish: true,
        monitorRenderDrift,
      });
      return snapshot;
    },
    /** Reports the first word still rendered; the engine keeps it until it changes. */
    observeVisibleWord: (word: number, now: number): void => {
      if (word === earliestVisibleWord) return;
      command({
        op: "view",
        now,
        earliestVisibleWord: word,
        deferAutomatic: null,
      });
    },
    state: () => state,
    isPrepared: (): boolean => owner.session() !== undefined,
    setRenderDriftMonitoring: (enabled: boolean): void => {
      monitorRenderDrift = enabled;
      if (owner.session() !== undefined) {
        command({
          op: "view",
          now: performance.now(),
          earliestVisibleWord: null,
          deferAutomatic: null,
          monitorRenderDrift: enabled,
        });
      }
    },
    isActive: (): boolean => state?.active === true && !state.ended,
    metadata: () => metadata,
    compositionCompletes: (data: string): boolean => {
      synchronize(performance.now());
      return live().compositionCompletes(encodeText(data));
    },
    getCurrentInput: (): string =>
      state === undefined ? "" : decodeText(state.inputValue),
    getInputForWord: (index: number): string => inputs.get(index) ?? "",
    getFinishReason: finishReason,
    buildEventLog: (): EventLog => toWebLog(live().log()),
    analyze: <Q extends Query>(log: WebLog | EventLog, query: Q) =>
      owner.api().analyze(toEngineLog(log), query),
    observe: (event: TransportEvent | WebEvent, now: number): Update =>
      command({
        op: "observe",
        now,
        eventType: event.type,
        eventData: toEngineEvent(event).data,
      }),
    subscribe: (project: Projection): (() => void) => {
      projections.add(project);
      return () => projections.delete(project);
    },
    on: <K extends keyof SessionEvents>(
      kind: K,
      listener: (event: SessionEvents[K]) => void,
    ): (() => void) => {
      listeners[kind].add(listener);
      return () => listeners[kind].delete(listener);
    },
    reset: (): void => {
      owner.invalidateSession();
      if (owner.session() !== undefined) {
        command({ op: "reset", now: performance.now() });
      }
    },
    start: (now: number): void => {
      command({ op: "start", now, date: Date.now() });
    },
    bailout: (now: number): void => {
      command({ op: "bailout", now, date: Date.now() });
    },
    finish: (now: number, failure?: string): void => {
      command({ op: "finish", now, date: Date.now(), reason: failure ?? null });
    },
    end: (now: number): void => {
      owner.invalidateSession();
      if (completion.phase === "pending") {
        const clock = completion.clock ?? { now, date: Date.now() };
        command({ op: "acknowledgeFinish", ...clock });
      } else {
        command({ op: "end", now, date: Date.now() });
      }
    },
    finalize: (now = performance.now()): EventLog => {
      command({ op: "finalize", now });
      const log = toWebLog(live().log());
      inputs.clear();
      for (const event of log.events) {
        if (event.type === "input") {
          inputs.set(event.data.wordIndex, event.data.inputValue);
          if (
            "clearedNextWord" in event.data &&
            event.data.clearedNextWord === true
          ) {
            inputs.delete(event.data.wordIndex + 1);
          }
        }
      }
      return log;
    },
    abandon: (now: number): { acc: number; seconds: number } => {
      owner.invalidateSession();
      command({ op: "abandon", now, date: Date.now() });
      const stats = owner
        .api()
        .analyze(live().log(), { op: "stats", now }).stats;
      return {
        acc: live().liveStats(now).acc,
        seconds: stats.incompleteTestSeconds,
      };
    },
    complete: (
      log: WebLog,
      context: CompletedEventContext,
    ): Omit<CompletedEvent, "hash" | "uid"> => {
      const result = owner.api().analyze(toEngineLog(log), {
        op: "completed",
        context: {
          ...context,
          config: projectEngineConfig(context.config),
          client: context.client ?? null,
          offline: context.offline ?? null,
          currentQuote:
            context.currentQuote === null
              ? null
              : {
                  id: context.currentQuote.id,
                  group: context.currentQuote.group,
                },
          customText: context.customText ?? null,
        },
      }).result;
      // Only representation/narrowed web identifiers differ. Frozen native/Wasm
      // DTO-schema/hash fixtures mechanically check this transport contract.
      return result as Omit<CompletedEvent, "hash" | "uid">;
    },
    getReplay: (): { words: string[]; steps: ReplayStep[] } => {
      const replay = owner.api().analyze(live().log(), {
        op: "replay",
        zen: peekConfig().mode === "zen",
      });
      return {
        words: replay.words.map(decodeText),
        steps: replay.steps.map((step) => ({
          ...step,
          ...(Array.isArray(step.value)
            ? { value: decodeText(step.value) }
            : {}),
        })) as ReplayStep[],
      };
    },
    liveStats: (now = performance.now()): Live => live().liveStats(now),
    clock: {
      start: (_now: number): void => {
        running = true;
      },
      stop: (): void => {
        running = false;
      },
      isRunning: (): boolean => running,
      advance: (now: number): number | null => {
        if (!running) return null;
        command({ op: "advance", now, date: Date.now() });
        if (!running || state?.ended) return null;
        const start = live().liveStats(now).timerStartMs;
        return start === null
          ? null
          : Math.max(0, start + (lastTick + 1) * 1000 - now);
      },
    },
    pace: {
      reset: (wpm?: number): boolean => {
        if (owner.session() === undefined) return false;
        return paceCommand({ op: "reset", wpm: wpm ?? null }).position !== null;
      },
      start: (now: number): void => {
        paceCommand({ op: "start", now });
      },
      step: () => paceCommand({ op: "step" }).position,
      isEnabled: (): boolean => pace.position !== null,
      getStepEnd: (): number => pace.stepEnd,
      getLastWpm: (): number => pace.lastWpm,
      rememberWpm: (wpm: number, repeating: boolean): void => {
        paceCommand({ op: "remember", wpm, repeating });
      },
    },
  };
});

/** Host guards consume a native decision, never infer rules from funbox names. */
export function isNoQuitActive(): boolean {
  const session = getEngineSession();
  return session.isPrepared() && session.restartPolicy().reason === "noQuit";
}
