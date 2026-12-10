import { createEffect, createSignal, JSXElement, Show } from "solid-js";

import { captureApplication } from "#app/application.ts";
import { waitForTestIdle } from "#app/test-idle.client.ts";

import { getAcceptedCookies, setAcceptedCookies } from "../../cookies";
import { hideModal, isModalOpen } from "../../states/modals";
import { getFocus } from "../../states/test";
import { cn } from "../../utils/cn";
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
        getFocus() && "opacity-0",
      )}
      inert={getFocus()}
    >
      <AnimatedModal
        id="Cookies"
        nonBlocking={true}
        modalClass="max-w-[460px] shadow-xl sm:p-5"
        wrapperClass="justify-end items-end sm:items-end sm:p-4"
        beforeShow={beforeShow}
        closeOnEscape={false}
        closeOnWrapperClick={false}
      >
        <H3
          text="We use cookies by the way"
          fa={{ icon: "fa-cookie-bite" }}
          class="mb-0 pb-0 text-xl sm:text-2xl"
        />
        <FadeSwitch value={showSettings()}>
          {(settings) => (
            <Show
              when={settings()}
              fallback={
                <div class="grid gap-4">
                  <div>
                    Cookies enhance your experience and help us improve our
                    website.
                  </div>
                  <div class="grid gap-2">
                    <Button
                      text="accept all"
                      active={true}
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
