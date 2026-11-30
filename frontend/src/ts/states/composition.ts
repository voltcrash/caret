import { createAppSignal } from "../../app/state";

const [getComposingState, setComposingState] = createAppSignal(false);
const [getCompositionData, setCompositionData] = createAppSignal("");
const [getLastInsertCompositionTextData, setLastInsertCompositionTextData] =
  createAppSignal("");
export const [getKoreanStatus, setKoreanStatus] = createAppSignal(false);

export { getLastInsertCompositionTextData, setLastInsertCompositionTextData };

export function getComposing(): boolean {
  return getComposingState();
}

export function setComposing(isComposing: boolean): void {
  setComposingState(isComposing);
}

export function setData(data: string): void {
  setCompositionData(data);
}

export function getData(): string {
  return getCompositionData();
}

export function resetComposition(): void {
  setComposingState(false);
  setCompositionData("");
  setLastInsertCompositionTextData("");
}
