import { createAppSignal } from "../../app/state";

export const [, setComposing] = createAppSignal(false);
export const [getData, setData] = createAppSignal("");
export const [
  getLastInsertCompositionTextData,
  setLastInsertCompositionTextData,
] = createAppSignal("");
export const [getKoreanStatus, setKoreanStatus] = createAppSignal(false);

export function resetComposition(): void {
  setComposing(false);
  setData("");
  setLastInsertCompositionTextData("");
}
