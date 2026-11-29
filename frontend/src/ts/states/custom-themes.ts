import { createAccountSignal } from "../../app/state";
import type { CustomTheme } from "@caret/schemas/users";

const [getReader, setReader] = createAccountSignal<
  (() => CustomTheme[]) | undefined
>(undefined);

/** Collections register after authentication; guest theme controls stay lightweight. */
export function bindCustomThemesReader(reader: () => CustomTheme[]): void {
  setReader(() => reader);
}

export function getCustomThemes(): CustomTheme[] {
  return getReader()?.() ?? [];
}

export function getCustomTheme(id: string): CustomTheme | undefined {
  return getCustomThemes().find((theme) => theme._id === id);
}
