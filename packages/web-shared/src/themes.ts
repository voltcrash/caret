import palettes from "./theme-palettes.json" with { type: "json" };
import type { ThemeName } from "@caret/schemas/configs";
import type { Theme } from "./theme-colors";

export {
  ThemeSchema,
  type Theme,
  type ColorName,
  convertCustomColorsToTheme,
  convertThemeToCustomColors,
} from "./theme-colors";

export const themes: Record<ThemeName, Theme> = palettes;

export type ThemeWithName = Theme & { name: ThemeName };
export const ThemesList: ThemeWithName[] = Object.keys(themes)
  .sort()
  .map((it) => ({
    ...themes[it as ThemeName],
    name: it as ThemeName,
  }));
