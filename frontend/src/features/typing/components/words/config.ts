import { isTypingRouteActive } from "../../scope";
import { updateWordLetters } from "./rendering";
import { updateWordJoining } from "./joining";
import { updateHintsPositionDebounced } from "./hints";
import { configEvent } from "#shared/events/config.ts";
import * as CompositionState from "#shared/states/composition.ts";
import { setTestFocusState } from "#shared/states/test.ts";
import { getActiveWordIndex } from "#features/typing/state/active-word.ts";
import {
  areTestElementsMounted,
  getWordsElement as getWordsEl,
} from "#features/typing/state/test-dom.ts";
import { getCurrentInput } from "../../runtime/events/data";

export function onWordsConfigChange({
  key,
  newValue,
}: Parameters<Parameters<typeof configEvent.subscribe>[0]>[0]): void {
  if (!areTestElementsMounted()) return;
  if (key === "showOutOfFocusWarning" && !newValue) {
    setTestFocusState("focused");
  }
  if (
    ["fontSize", "fontFamily", "blindMode", "hideExtraLetters"].includes(
      key ?? "",
    )
  ) {
    void updateHintsPositionDebounced();
  }
  if (key === "highlightMode") {
    if (isTypingRouteActive()) {
      void updateWordLetters({
        input: getCurrentInput(),
        wordIndex: getActiveWordIndex(),
        compositionData: CompositionState.getData(),
      });
    }
  }
  if (key === "fontFamily") {
    updateWordJoining(key, getWordsEl());
  }
}
