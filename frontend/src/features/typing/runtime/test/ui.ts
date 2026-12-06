// Logic callers retain their API; Words owns the imperative rendering lifecycle.
export { updateHintsPositionDebounced } from "../../components/words/hints";
export { lineState } from "../../components/words/line-state";
export { focusWords } from "../../components/words/focus";
export { getWordElement } from "../../components/words/elements";
export {
  appendEmptyWordElement,
  addWord,
  clearWords,
  getPendingWordData,
  updateWordLetters,
  getActiveWordTopAndHeightWithDifferentData,
  syncReplayedWords,
} from "../../components/words/rendering";
export { updateWordsInputPosition } from "../../components/words/sizing";
export { centerActiveLine } from "../../components/words/line-jumping";
export { scrollTape } from "../../components/words/tape";
export { setJoiningClass } from "../../components/words/joining";
export {
  afterTestTextInput,
  afterTestCompositionUpdate,
  afterTestDelete,
  beforeTestWordChange,
  afterTestWordChange,
  onTestStart,
  fadeOutForRestart,
  fadeInAfterRestart,
  onTestRestart,
  onTestFinish,
} from "../../components/words/lifecycle";
