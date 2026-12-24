import { JSXElement } from "solid-js";

import { CaretWordmark } from "../../../components/brand/caret-wordmark";

export function StandaloneHeader(props: { label: string }): JSXElement {
  return (
    <header class="grid grid-flow-col grid-cols-[auto_1fr] items-center gap-2 text-[2.5rem] leading-[2.3rem] select-none [grid-template-areas:'logo_menu']">
      {/* Standalone pages leave the app router; load home as a document. */}
      <a
        id="logo"
        href="/"
        class="-mx-1 grid cursor-pointer gap-2 px-1 py-[0.35rem] whitespace-normal text-text no-underline transition-none select-none sm:whitespace-nowrap"
      >
        <div class="text relative -mt-[0.23em] [font-family:'Lexend_Deca',sans-serif] text-[1.5rem] leading-[1.5rem] font-normal transition-colors sm:text-[2rem] sm:leading-[2rem]">
          <CaretWordmark markClass="fill-main transition-[fill]" />{" "}
          <span class="text-main">{props.label}</span>
        </div>
      </a>
    </header>
  );
}
