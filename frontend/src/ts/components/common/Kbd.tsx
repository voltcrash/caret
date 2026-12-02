import { createFormatForDisplay, HotkeyChord } from "@tanstack/solid-hotkeys";
import { JSXElement } from "solid-js";

type Props =
  | { hotkey: HotkeyChord; text?: undefined }
  | { hotkey?: undefined; text: string };

/** Call in a component; formats `Mod+K` as `ctrl + k`. */
export function createFormatHotkey(): (hotkey: HotkeyChord) => string {
  const formatForDisplay = createFormatForDisplay();
  return (hotkey) =>
    formatForDisplay(hotkey, { useSymbols: false })
      .toLowerCase()
      .replace(/\+/g, " + ");
}

export function Kbd(props: Props): JSXElement {
  const formatHotkey = createFormatHotkey();
  return <kbd>{props.hotkey ? formatHotkey(props.hotkey) : props.text}</kbd>;
}
