import { JSXElement, onCleanup, onMount } from "solid-js";

import {
  isJoiningScript,
  isLanguageRightToLeft,
} from "#features/typing/state/direction.ts";
import { showOutOfFocusWarning } from "#features/typing/state/out-of-focus.ts";
import { getConfig } from "#shared/config/store.ts";
import { configEvent } from "#shared/events/config.ts";
import { getBackground } from "#shared/states/background.ts";
import { areWordsVisible, isReadAheadDisabled } from "#shared/states/funbox.ts";
import { cn } from "#shared/utils/cn.ts";
import { cancelPendingAnimationFramesStartingWith } from "#shared/utils/debounced-animation-frame.ts";

import { onWordsConfigChange } from "./words/config";
import { disposeWordRendering } from "./words/rendering";

// D1: Solid owns this container; letter updates and positioning stay imperative.
export function Words(props: {
  ref: (element: HTMLDivElement) => void;
}): JSXElement {
  onMount(() => {
    configEvent.useListener(onWordsConfigChange);
    onCleanup(() => {
      cancelPendingAnimationFramesStartingWith("test-ui");
      disposeWordRendering();
    });
  });
  return (
    <div
      id="words"
      ref={(el) => {
        props.ref(el);
      }}
      class={cn(
        "full-width flex h-fit w-full flex-wrap content-start pb-[0.5em] select-none",
        getBackground().url !== "" && "noErrorBorder",
        showOutOfFocusWarning() && "blurred opacity-25 blur-[4px]",
        isReadAheadDisabled() && "read_ahead_disabled",
        !areWordsVisible() && "hidden",
        getConfig.tapeMode !== "off" && "tape",
        getConfig.blindMode && "blind",
        (getConfig.indicateTypos === "below" ||
          getConfig.indicateTypos === "both") &&
          "indicateTyposBelow",
        getConfig.hideExtraLetters && "hideExtraLetters",
        getConfig.flipTestColors && "flipped",
        getConfig.colorfulMode && "colorfulMode",
        isLanguageRightToLeft() && "rightToLeftTest",
        isJoiningScript() && "joiningScript",
        getConfig.highlightMode !== null &&
          `highlight-${getConfig.highlightMode.replaceAll("_", "-")}`,
        getConfig.typedEffect !== null &&
          `typed-effect-${getConfig.typedEffect.replaceAll("_", "-")}`,
      )}
      style={{ transition: showOutOfFocusWarning() ? "0.25s" : "none" }}
    ></div>
  );
}
