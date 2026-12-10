import type { JSXElement } from "solid-js";

/** Lightweight name + level display matching User geometry before the User chunk or snapshot arrives. */
export function AccountPreview(props: {
  name?: string;
  level?: number;
}): JSXElement {
  return (
    <div class="grid min-w-0 max-w-full auto-cols-[minmax(0,max-content)] grid-flow-col place-items-center gap-[0.5em]">
      <div
        class={
          props.name === undefined
            ? "hidden min-w-0 truncate text-em-xs before:content-[var(--startup-account-name)] sm:block"
            : "hidden min-w-0 truncate text-em-xs sm:block"
        }
      >
        {props.name}
      </div>
      <div
        class={
          props.level === undefined
            ? "rounded-half bg-(--themable-button-text) px-[0.5em] py-[0.1em] text-[0.7em] text-(--bg-color) before:content-[var(--startup-account-level)]"
            : "rounded-half bg-(--themable-button-text) px-[0.5em] py-[0.1em] text-[0.7em] text-(--bg-color)"
        }
      >
        {props.level}
      </div>
    </div>
  );
}
