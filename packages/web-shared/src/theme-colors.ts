import {
  ColorHexValueSchema,
  type CustomThemeColors,
} from "@caret/schemas/configs";
import { z } from "zod";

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
});
export type Theme = z.infer<typeof ThemeSchema>;
export type ColorName = keyof Omit<Theme, "hasCss">;

export const azureTheme: Theme = {
  bg: "#0b0d1c",
  main: "#4ea8ff",
  caret: "#4ea8ff",
  sub: "#8290b4",
  subAlt: "#151a30",
  text: "#e4ebff",
  error: "#ff6b5e",
  errorExtra: "#b8423a",
  colorfulError: "#ff6b5e",
  colorfulErrorExtra: "#b8423a",
};

export function convertCustomColorsToTheme(colors: CustomThemeColors): Theme {
  return {
    bg: colors[0],
    main: colors[1],
    caret: colors[2],
    sub: colors[3],
    subAlt: colors[4],
    text: colors[5],
    error: colors[6],
    errorExtra: colors[7],
    colorfulError: colors[8],
    colorfulErrorExtra: colors[9],
  };
}

export function convertThemeToCustomColors(theme: Theme): CustomThemeColors {
  return [
    theme.bg,
    theme.main,
    theme.caret,
    theme.sub,
    theme.subAlt,
    theme.text,
    theme.error,
    theme.errorExtra,
    theme.colorfulError,
    theme.colorfulErrorExtra,
  ];
}
