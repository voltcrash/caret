import { JSXElement } from "solid-js";

import { getIsScreenshotting } from "../../../states/core";
import { showModal } from "../../../states/modals";
import { getFocus } from "../../../states/test";
import { cn } from "../../../utils/cn";
import { Fa } from "../../common/Fa";

// touch has no ctrl+shift+p or esc, so the palette gets a floating button.
// z-30: above the fixed header, below selects, menus and dialogs
export function CommandPaletteButton(): JSXElement {
  const hidden = (): boolean => getFocus() || getIsScreenshotting();
  return (
    <div class="content-grid pointer-events-none fixed top-0 left-0 z-30 hidden h-full w-full pointer-coarse:grid">
      <button
        aria-label="Command palette"
        class={cn(
          "breakout pointer-events-auto mb-[max(2rem,calc(env(safe-area-inset-bottom,0px)+1rem))] grid h-12 w-12 cursor-pointer place-items-center place-self-end rounded-full bg-main text-[1.25rem] text-bg ring-4 ring-bg transition-opacity duration-125 active:bg-text sm:h-16 sm:w-16 sm:text-[1.75rem] sm:ring-8",
          hidden() && "pointer-events-none opacity-0",
          // screenshots skip display:none, a fading button would still show
          getIsScreenshotting() && "hidden",
        )}
        style={{ "grid-column": "content-end/breakout-end" }}
        disabled={hidden()}
        aria-hidden={hidden()}
        type="button"
        onClick={() => showModal("Commandline")}
      >
        <Fa icon="fa-terminal" />
      </button>
    </div>
  );
}
