import { updateWordsMargin } from "./margins";
import { centerActiveLine } from "./line-jumping";
import {
  updateWordsInputPosition,
  updateWordsWrapperHeight,
  updateWordsWidth,
} from "./sizing";
import { updateHintsPositionDebounced } from "./hints";
import { peekConfig } from "#shared/config/store.ts";
import * as Caret from "../../runtime/caret";

/** Recompute layout measurements after words or visual configuration change. */
export function updateWordWrapperClasses(): void {
  updateWordsWidth();
  updateWordsWrapperHeight(true);
  if (!peekConfig().showAllLines) {
    void centerActiveLine();
  }
  updateWordsMargin();
  updateWordsInputPosition();
  void updateHintsPositionDebounced();
  Caret.updatePosition(true);
}
