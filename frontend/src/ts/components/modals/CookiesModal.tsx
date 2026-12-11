import {
  createEffect,
  createSignal,
  JSXElement,
  onCleanup,
  onMount,
  Show,
} from "solid-js";

import { captureApplication } from "#app/application.ts";
import { waitForTestIdle } from "#app/test-idle.client.ts";

import { getAcceptedCookies, setAcceptedCookies } from "../../cookies";
import { hideModal, isModalOpen } from "../../states/modals";
import { getFocus } from "../../states/test";
import { cn } from "../../utils/cn";
import { isCoarsePointer } from "../../utils/pointer";
import { AnimatedModal } from "../common/animated-modal/AnimatedModal";
import { Button } from "../common/Button";
import { FadeSwitch } from "../common/FadeSwitch";
import { H3 } from "../common/Headers";

export function CookiesModal(): JSXElement {
  const signal = captureApplication().signal;
  const beforeShow = async (): Promise<void> => {
    // Loading this lazy dialog may outlive the idle moment that requested it.
    await waitForTestIdle(signal, true).catch(() => undefined);
  };
  const [showSettings, setShowSettings] = createSignal(false);
  const [accepted, setAccepted] = createSignal(
    getAcceptedCookies() ?? {
      security: true,
      analytics: false,
      sentry: false,
    },
  );

  // Touch keyboards shrink the viewport before the first keystroke sets focus mode.
  const [touchTyping, setTouchTyping] = createSignal(false);
  onMount(() => {
    const sync = (): void => {
      setTouchTyping(
        isCoarsePointer() && document.activeElement?.id === "wordsInput",
      );
    };
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", sync);
    onCleanup(() => {
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", sync);
    });
  });
  const hidden = (): boolean => getFocus() || touchTyping();

  createEffect(() => {
    if (!isModalOpen("Cookies")) {
      setShowSettings(false);
      setAccepted(
        getAcceptedCookies() ?? {
          security: true,
          analytics: false,
          sentry: false,
        },
      );
    }
  });

  return (
    <div
      data-ui-element="cookiesPromptLayer"
      class={cn(
        "pointer-events-none fixed inset-0 z-1000 transition-opacity duration-125",
        hidden() && "opacity-0",
      )}
      inert={hidden()}
    >
      <AnimatedModal
        id="Cookies"
        nonBlocking={true}
        mobileSheet={false}
        modalClass="max-w-[460px] gap-2 p-3 shadow-xl sm:gap-4 sm:p-5"
        wrapperClass="justify-end items-end p-2 xs:p-2 sm:items-end sm:p-4"
        beforeShow={beforeShow}
        closeOnEscape={false}
        closeOnWrapperClick={false}
      >
        <H3
          text="We use cookies by the way"
          fa={{ icon: "fa-cookie-bite" }}
          class="mb-0 pb-0 text-base sm:text-2xl"
        />
        <FadeSwitch value={showSettings()}>
          {(settings) => (
            <Show
              when={settings()}
              fallback={
                <div class="grid gap-2 sm:gap-4">
                  <div class="text-xs leading-snug sm:text-base sm:leading-normal">
                    Cookies enhance your experience and help us improve our
                    website.
                  </div>
                  <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-1 sm:gap-2">
                    <Button
                      text="accept all"
                      active={true}
                      class="text-xs sm:text-base"
                      onClick={() => {
                        setAccepted({
                          security: true,
                          analytics: true,
                          sentry: true,
                        });
                        setAcceptedCookies(accepted());
                        hideModal("Cookies");
                      }}
                    />
                    <Button
                      text="reject non-essential"
                      class="text-xs sm:text-base"
                      onClick={() => {
                        setAccepted({
                          security: true,
                          analytics: false,
                          sentry: false,
                        });
                        setAcceptedCookies(accepted());
                        hideModal("Cookies");
                      }}
                    />
                    <Button
                      text="more options"
                      class="col-span-2 text-xs sm:col-span-1 sm:text-base max-sm:py-1.5 max-sm:pointer-coarse:min-h-9"
                      onClick={() => setShowSettings(true)}
                    />
                  </div>
                </div>
              }
            >
              <div class="grid gap-4">
                <SettingsSection
                  title="security"
                  description={
                    <div>
                      Essential authentication and Cloudflare storage keep you
                      signed in and protect the site.
                    </div>
                  }
                  checked={true}
                  disabled={true}
                />
                <SettingsSection
                  title="analytics"
                  description="Optional host-provided Google Analytics measures site usage when configured."
                  checked={accepted().analytics}
                  onChange={(checked) =>
                    setAccepted({ ...accepted(), analytics: checked })
                  }
                />
                <SettingsSection
                  title="sentry"
                  description="Optional Sentry reports errors and performance. Signed-in reports may include your account ID and username. Session replay is disabled."
                  checked={accepted().sentry}
                  onChange={(checked) =>
                    setAccepted({ ...accepted(), sentry: checked })
                  }
                />
                <Button
                  text="accept selected"
                  onClick={() => {
                    setAcceptedCookies(accepted());
                    hideModal("Cookies");
                  }}
                />
              </div>
            </Show>
          )}
        </FadeSwitch>
      </AnimatedModal>
    </div>
  );
}

function SettingsSection(props: {
  title: string;
  description: string | JSXElement;
  checked: boolean;
  disabled?: boolean;
  hideCheckbox?: boolean;
  onChange?: (checked: boolean) => void;
}): JSXElement {
  return (
    <label
      class={cn(
        "grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[auto_1fr]",
        props.hideCheckbox && "grid-cols-1 sm:grid-cols-1",
      )}
    >
      <div class="grid gap-1">
        <div class="text-sub">{props.title}</div>
        <div class="text-text">{props.description}</div>
      </div>
      <input
        type="checkbox"
        class="text-2xl"
        checked={props.checked}
        disabled={props.disabled}
        hidden={props.hideCheckbox}
        onChange={(e) => props.onChange?.(e.currentTarget.checked)}
      />
    </label>
  );
}
