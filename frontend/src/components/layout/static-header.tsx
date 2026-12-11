import { Show, type JSXElement } from "solid-js";

import type { FaSolidIcon } from "../../ts/types/font-awesome";

import { Button } from "../../ts/components/common/Button";
import { Fa } from "../../ts/components/common/Fa";
import { Link } from "../../ts/components/common/Link";
import { CaretMark } from "../brand/caret-mark";
import { CaretWordmark } from "../brand/caret-wordmark";
import { AccountPreview } from "./account-preview";
import { AccountSlot } from "./account-slot";

const touchTarget =
  "pointer-coarse:relative pointer-coarse:before:absolute pointer-coarse:before:-inset-1 pointer-coarse:before:content-['']";
const navButton = `aspect-square ${touchTarget}`;

/**
 * Server-rendered header with the browser header's geometry and links. The
 * interactive header (account, focus state) replaces it after hydration.
 */
export function StaticHeader(props: {
  fixed: boolean;
  hasSessionCookie?: boolean;
}): JSXElement {
  const item = (href: string, icon: FaSolidIcon, label: string) => (
    <Button
      variant="text"
      fa={{ icon, fixedWidth: true }}
      router-link
      href={href}
      class={navButton}
      dataset={{ "data-nav-item": label.toLowerCase(), "aria-label": label }}
    />
  );
  return (
    <header
      class={
        props.fixed
          ? "relative z-20 -mt-[max(2rem,env(safe-area-inset-top,0px))] -mb-4 flex place-items-center gap-2 pt-[max(2rem,env(safe-area-inset-top,0px))] pb-4"
          : "flex place-items-center gap-2"
      }
      data-ui-element="header"
    >
      <div
        class="relative flex h-6 w-max"
        style={{ "font-family": "Lexend Deca ,sans-serif" }}
        data-ui-element="logo"
      >
        <Link
          href="/"
          class="-m-2 flex h-6 items-center gap-2 rounded-[0.8rem] p-2"
          aria-label="Caret Home"
          style={{ "box-sizing": "content-box" }}
        >
          <CaretMark class="h-full w-auto shrink-0 fill-current text-main sm:hidden" />
          <div class="hidden h-6 place-content-center text-[2rem] leading-0 sm:grid">
            <div class="-mt-[0.11em] text-text">
              <CaretWordmark />
            </div>
          </div>
        </Link>
        <span
          aria-hidden="true"
          data-ui-element="startupThemeIndicator"
          class='absolute top-full right-0 mt-0.5 hidden text-xs leading-none whitespace-nowrap text-text/80 before:content-[var(--startup-theme-name,"azure")] sm:inline-flex'
        ></span>
      </div>
      <nav
        aria-label="Main navigation"
        class="z-5 flex w-full items-center gap-0 xs:gap-1 md:gap-2"
      >
        {item("/leaderboards", "fa-crown", "Leaderboards")}
        <Button
          variant="text"
          fa={{ icon: "fa-github", variant: "brand", fixedWidth: true }}
          href="https://github.com/voltcrash/caret"
          class={navButton}
          dataset={{ "data-nav-item": "github", "aria-label": "GitHub" }}
        />
        {item("/settings", "fa-cog", "Settings")}
        <Button
          variant="text"
          fa={{ icon: "fa-circle-info", fixedWidth: true }}
          router-link
          href="/about"
          class={navButton}
          dataset={{ "data-nav-item": "about", "aria-label": "About Caret" }}
        />
        <AccountSlot>
          <Show
            when={props.hasSessionCookie}
            fallback={
              <Button
                variant="text"
                href="/login"
                router-link
                fa={{ icon: "fa-user", variant: "regular", fixedWidth: true }}
                class={navButton}
                dataset={{ "data-nav-item": "login", "aria-label": "Sign in" }}
              />
            }
          >
            <Button
              variant="text"
              href="/account"
              router-link
              class={`aspect-square min-w-0 max-w-full in-data-[startup-account]:aspect-auto in-data-[startup-account]:h-9 ${touchTarget}`}
              dataset={{ "data-nav-item": "account", "aria-label": "Account" }}
            >
              <Fa
                icon="fa-user"
                variant="regular"
                fixedWidth
                class="in-data-[startup-account]:hidden"
              />
              <span class="hidden min-w-0 max-w-full in-data-[startup-account]:contents">
                <AccountPreview />
              </span>
            </Button>
          </Show>
        </AccountSlot>
      </nav>
    </header>
  );
}
