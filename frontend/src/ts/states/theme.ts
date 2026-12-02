import { createAppSignal } from "../../app/state";
import {
  azureTheme,
  type ColorName,
  type Theme,
} from "@caret/web-shared/theme-colors";
import type { ThemeName } from "@caret/schemas/configs";

export type ThemeIdentifier = ThemeName | "custom";
const defaultTheme: Theme & { name: ThemeIdentifier; preview?: boolean } = {
  name: "azure",
  ...azureTheme,
};

export const [getTheme, setTheme] = createAppSignal(defaultTheme);

export function updateThemeColor(key: ColorName, color: string): void {
  setTheme((prev) => ({
    ...prev,
    [key]: color,
  }));
}
