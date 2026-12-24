import { EngineFailure } from "@caret/typing-engine/failure";
import { decodeText, encodeText } from "@caret/typing-engine/text";
import { getBrowserEngine } from "#shared/engine/owner.client.ts";
import { getEngineSession } from "../../runtime/session.client";
import { getContentHost } from "../../runtime/content/host.client";
import { peekConfig } from "#shared/config/store.ts";
import { isTestRestarting, isResultCalculating } from "#shared/states/test.ts";
import { isCorrectShiftUsed } from "../state";
import {
  getInputElementValue,
  setInputElementValue,
  appendToInputElementValue,
  holdInputElementValue,
  releaseInputElementValue,
} from "#features/typing/input/input-element.ts";
import { isCoarsePointer } from "#shared/utils/pointer.ts";
import {
  baseLayout,
  insertionLayout,
  observeInputView,
  onBeforeInsertText,
} from "./before-insert-text";

type OnInsertTextParams = {
  now: number;
  data: string;
  isCompositionEnding?: true;
  lastInMultiIndex?: boolean;
  automatic?: true;
};
export async function onInsertText(options: OnInsertTextParams): Promise<void> {
  if (options.data.length === 0) {
    return;
  }
  const session = getEngineSession();
  if (!session.isPrepared() || isTestRestarting() || isResultCalculating()) {
    return;
  }
  const lease = getBrowserEngine().captureSession();
  // Browsers have already inserted this batch. Restore the baseline so layout
  // measurements see the same per-unit DOM as physical typing/IME previously did.
  const baseline = getInputElementValue().inputValue.slice(
    0,
    -options.data.length,
  );
  // Writing the baseline costs a layout, and the typed value usually replaces it
  // at once. IMEs and touch keyboards still get the write that resets them.
  if (options.isCompositionEnding === true || isCoarsePointer()) {
    setInputElementValue(baseline);
    await insertUnits(options, session, lease);
    return;
  }
  holdInputElementValue(baseline);
  try {
    await insertUnits(options, session, lease);
  } finally {
    releaseInputElementValue();
  }
}

async function insertUnits(
  options: OnInsertTextParams,
  session: ReturnType<typeof getEngineSession>,
  lease: ReturnType<ReturnType<typeof getBrowserEngine>["captureSession"]>,
): Promise<void> {
  for (let index = 0; index < options.data.length; index++) {
    if (!lease.isCurrent()) {
      return;
    }
    const raw = options.data.charAt(index); // Explicit JavaScript UTF-16 units.
    const layout = baseLayout();
    const preflight = session.preflight(raw, layout);
    const prepared =
      preflight.expanded === undefined ? raw : decodeText(preflight.expanded);
    for (let part = 0; part < prepared.length; part++) {
      if (!lease.isCurrent()) {
        return;
      }
      const data = prepared.charAt(part);
      observeInputView(options.now);
      const update = session.command({
        op: "insert",
        now: options.now,
        date: Date.now(),
        data: encodeText(data),
        correctShiftUsed:
          peekConfig().oppositeShiftMode === "off"
            ? null
            : isCorrectShiftUsed(),
        automatic: options.automatic ?? null,
        isCompositionEnding: options.isCompositionEnding ?? null,
        layout: {
          // An unexpanded unit was already checked against this same state.
          ...(preflight.expanded === undefined
            ? insertionLayout(data, layout, preflight)
            : insertionLayout(data)),
          finalInBatch:
            index === options.data.length - 1 &&
            part === prepared.length - 1 &&
            options.lastInMultiIndex !== false,
        },
      });
      if (update.awaitingContent && update.contentRequest !== undefined) {
        try {
          await getContentHost().supplyActive(update.contentRequest);
        } catch (error) {
          if (
            !lease.isCurrent() ||
            (error instanceof DOMException && error.name === "AbortError") ||
            (error instanceof EngineFailure && error.code === "staleRequest")
          ) {
            return;
          }
          throw error;
        }
      }
    }
  }
}
export async function emulateInsertText(
  options: OnInsertTextParams,
): Promise<void> {
  if (onBeforeInsertText(options.data)) {
    return;
  }
  appendToInputElementValue(options.data);
  await onInsertText(options);
}
