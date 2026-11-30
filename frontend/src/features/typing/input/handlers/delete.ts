import { encodeText } from "@caret/typing-engine/text";
import { getEngineSession } from "../../runtime/session.client";
import { getInputElementValue } from "#features/typing/input/input-element.ts";
import type { DeleteInputType } from "@caret/web-shared/input/input-type";
import { observeInputView } from "./before-insert-text";

export function onDelete(inputType: DeleteInputType, now: number): void {
  const session = getEngineSession();
  if (!session.isPrepared()) {
    return;
  }
  const { inputValue, realInputValue } = getInputElementValue();
  observeInputView(now);
  session.command({
    op: "delete",
    now,
    date: Date.now(),
    kind: inputType,
    observedInput: encodeText(inputValue),
    sentinelRemoved: realInputValue === "",
  });
}
