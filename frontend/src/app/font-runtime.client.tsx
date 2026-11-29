import { MetaProvider, Style } from "@solidjs/meta";
import { createEffect, type JSXElement } from "solid-js";

import { configEvent } from "../ts/events/config";
import { getFontFace, getFontFamily } from "../ts/states/app";
import { applyFontFamily } from "./fonts.client";
import { preferencesReadiness } from "./readiness";

/** Font work runs after mount; IndexedDB/language reads never gate the shell. */
export function FontRuntime(): JSXElement {
  createEffect(() => {
    const font = getFontFamily();
    if (font !== undefined) {
      document.documentElement.style.setProperty("--font", font);
    }
  });
  const apply = (): void => {
    void applyFontFamily().catch((error: unknown) =>
      console.error("Failed to apply font", error),
    );
  };
  const ready = () => preferencesReadiness().state().status === "ready";
  let fullConfigChange = false;
  let fontBatchDirty = false;
  configEvent.useListener(({ key, partial }) => {
    if (key === "fullConfigChange") {
      fullConfigChange = true;
      fontBatchDirty = false;
    } else if (key === "fullConfigChangeFinished") {
      fullConfigChange = false;
      const shouldApply = !partial || fontBatchDirty;
      fontBatchDirty = false;
      if (ready() && shouldApply) apply();
    } else if (key === "fontFamily" || key === "language") {
      if (fullConfigChange) {
        fontBatchDirty = true;
      } else if (ready()) {
        apply();
      }
    }
  });
  createEffect(() => {
    if (ready()) apply();
  });
  return (
    <MetaProvider>
      <Style class="customFont">{getFontFace()}</Style>
    </MetaProvider>
  );
}
