import { ColorHexValueSchema, type ThemeName } from "@caret/schemas/configs";
import { z } from "zod";
import palettes from "./theme-palettes.json" with { type: "json" };
import type { Theme } from "./theme-colors";

export {
  type Theme,
  type ColorName,
  convertCustomColorsToTheme,
  convertThemeToCustomColors,
} from "./theme-colors";

export const ThemeSchema = z.object({
  hasCss: z.boolean().optional(),
  bg: ColorHexValueSchema,
  main: ColorHexValueSchema,
  caret: ColorHexValueSchema,
  sub: ColorHexValueSchema,
  subAlt: ColorHexValueSchema,
  text: ColorHexValueSchema,
  error: ColorHexValueSchema,
  errorExtra: ColorHexValueSchema,
  colorfulError: ColorHexValueSchema,
  colorfulErrorExtra: ColorHexValueSchema,
}) satisfies z.ZodType<Theme>;

export const themes: Record<ThemeName, Theme> = palettes;

export type ThemeWithName = Theme & { name: ThemeName };
export const ThemesList: ThemeWithName[] = Object.keys(themes)
  .sort()
  .map((it) => ({
    ...themes[it as ThemeName],
    name: it as ThemeName,
  }));
