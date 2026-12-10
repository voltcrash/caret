import { For, Show, type JSXElement } from "solid-js";

import type { InitialTypingSnapshot } from "#shared/config/typing-preview.ts";
import type { FaSolidIcon } from "#shared/types/font-awesome.d.ts";

import { Button } from "#shared/components/common/Button.tsx";
import { cn } from "#shared/utils/cn.ts";

import { variables, buttonClass, cardClass } from "../config-layout";
import { PersonalNotices } from "../personal-notices";
import { InitialKeymap } from "./keymap";

const modes: { value: string; icon: FaSolidIcon }[] = [
  { value: "time", icon: "fa-clock" },
  { value: "words", icon: "fa-font" },
  { value: "quote", icon: "fa-quote-left" },
  { value: "zen", icon: "fa-mountain" },
  { value: "custom", icon: "fa-wrench" },
];

/** The engine reproduces this unplayed paragraph before accepting input. */
export function InitialTypingView(props: {
  snapshot: InitialTypingSnapshot;
}): JSXElement {
  const config = () => props.snapshot.settings;
  const control = (
    text: string | undefined,
    icon?: FaSolidIcon,
    active = false,
    label = text,
    disabled = false,
  ) => (
    <Button
      variant="text"
      text={text}
      fa={icon === undefined ? undefined : { icon, fixedWidth: true }}
      class={cn(buttonClass, "pointer-events-none")}
      active={active}
      disabled={disabled}
      aria-label={label}
      tabIndex={-1}
      dataset={{ "aria-disabled": "true" }}
    />
  );
  const countOptions = () =>
    config().mode === "time" ? [15, 30, 60, 120] : [10, 25, 50, 100];
  const count = () =>
    config().mode === "time" ? config().time : config().words;
  const caretLeft = (): string | undefined => {
    if (config().tapeMode === "off") return undefined;
    const margin = `${config().tapeMargin}%`;
    switch (config().caretStyle) {
      case "underline":
      case "block":
      case "outline":
        return margin;
      case "carrot":
        return `calc(${margin} - 0.125em)`;
      case "banana":
        return `calc(${margin} - 0.5em)`;
      default:
        return `calc(${margin} - 0.05em)`;
    }
  };
  const previewMeta = () =>
    JSON.stringify({
      mode: config().mode,
      time: config().time,
      words: config().words,
      language: config().language,
      punctuation: config().punctuation,
      numbers: config().numbers,
    });
  return (
    <div
      class="page pageTest full-width content-grid relative col-[full-width] grid h-full grid-rows-[1fr_auto_1fr]"
      data-initial-typing
      data-initial-preview={previewMeta()}
    >
      <div class="full-width">
        <div
          class={cn(
            variables,
            "group relative mb-8 hidden w-max grid-cols-[1fr_auto_1fr] justify-center place-self-center [font-size:var(--font-size)] md:grid pointer-coarse:hidden! mx-auto",
          )}
          data-ui-element="initialTestConfig"
        >
          <div class="mr-(--card-gap) w-max place-self-end">
            <Show when={config().mode !== "zen"}>
              <div class={cardClass}>
                {control(
                  "punctuation",
                  "fa-at",
                  config().punctuation,
                  "punctuation",
                  config().mode === "quote",
                )}
                {control(
                  "numbers",
                  "fa-hashtag",
                  config().numbers,
                  "numbers",
                  config().mode === "quote",
                )}
              </div>
            </Show>
          </div>
          <div class={cn("z-2", cardClass)}>
            <For each={modes}>
              {(mode) =>
                control(mode.value, mode.icon, config().mode === mode.value)
              }
            </For>
          </div>
          <div class="relative grid w-max">
            <Show when={config().mode !== "zen"}>
              <div
                class={cn(
                  cardClass,
                  "z-2 col-start-1 row-start-1 grid w-max place-self-start grid-flow-col ml-(--card-gap)",
                )}
              >
                <Show
                  when={config().mode === "time" || config().mode === "words"}
                >
                  <For each={countOptions()}>
                    {(value) =>
                      control(`${value}`, undefined, count() === value)
                    }
                  </For>
                  {control(
                    undefined,
                    "fa-tools",
                    !countOptions().includes(count()),
                    config().mode === "time"
                      ? "Custom test duration"
                      : "Custom word count",
                  )}
                </Show>
                <Show when={config().mode === "quote"}>
                  <For
                    each={[
                      { text: "all", length: -1 },
                      { text: "short", length: 0 },
                      { text: "medium", length: 1 },
                      { text: "long", length: 2 },
                      { text: "thicc", length: 3 },
                    ]}
                  >
                    {(label) =>
                      control(
                        label.text,
                        undefined,
                        label.length === -1
                          ? config().quoteLength.length === 4
                          : config().quoteLength.length === 1 &&
                              config().quoteLength[0] === label.length,
                      )
                    }
                  </For>
                  {control(undefined, "fa-search", false, "Search quotes")}
                </Show>
                <Show when={config().mode === "custom"}>
                  {control("change")}
                </Show>
              </div>
            </Show>
          </div>
        </div>
        <Button
          class="pointer-events-none mx-auto flex min-h-11 max-w-full place-self-center px-4 py-2 text-sub md:hidden pointer-coarse:flex!"
          variant="button"
          fa={{ icon: "fa-cog", class: "shrink-0" }}
          tabIndex={-1}
          dataset={{ "aria-disabled": "true" }}
        >
          <span class="sr-only">test settings: </span>
          <span>
            {config().mode}{" "}
            <Show when={config().mode === "time" || config().mode === "words"}>
              {count()}
            </Show>
          </span>
        </Button>
      </div>
      <div
        class={cn(
          "content-grid relative mx-auto w-full",
          config().maxLineWidth === 0 ? "content" : "full-width-padding",
        )}
        style={{
          "font-size": `calc(var(--startup-font-size, ${config().fontSize}rem) * var(--words-font-scale, 1))`,
          "max-width":
            config().maxLineWidth === 0 || config().tapeMode !== "off"
              ? "100%"
              : `${config().maxLineWidth}ch`,
        }}
      >
        <Show when={config().showTestModesNotice}>
          <div class="flex flex-wrap justify-center gap-x-4 gap-y-2 text-base text-sub select-none sm:gap-y-0">
            <Show when={config().mode !== "zen"}>
              <Button
                variant="text"
                class="pointer-events-none max-w-full gap-3 text-center [overflow-wrap:anywhere] pointer-coarse:min-h-11"
                fa={{ icon: "fa-globe-americas" }}
                text={(config().mode === "quote"
                  ? config().language.replace(/_\d*k$/g, "")
                  : config().language
                ).replaceAll("_", " ")}
                tabIndex={-1}
                dataset={{ "aria-disabled": "true" }}
              />
            </Show>
          </div>
          <PersonalNotices />
        </Show>
        <div
          class={cn(
            "full-width relative",
            config().tapeMode !== "off"
              ? "h-fit overflow-hidden [mask-image:linear-gradient(90deg,transparent_1%,black_10%,black_90%,transparent_99%)]"
              : config().showAllLines && config().mode !== "time"
                ? "overflow-visible"
                : "h-[calc((1.5em+2px+round(down,0.05em,1px))*3)] overflow-hidden",
          )}
          translate="no"
        >
          <div
            data-initial-words
            class={cn(
              "full-width flex h-fit w-full flex-wrap content-start pb-[0.5em] text-sub select-none",
              config().tapeMode !== "off" && "tape",
              config().flipTestColors && "flipped",
              config().colorfulMode && "colorfulMode",
              config().highlightMode !== null &&
                `highlight-${config().highlightMode.replaceAll("_", "-")}`,
            )}
            style={
              config().tapeMode !== "off"
                ? { translate: `${config().tapeMargin}%` }
                : undefined
            }
          >
            <For
              each={(props.snapshot.version === 2
                ? props.snapshot.words
                : []
              ).map((word) => (word.endsWith(" ") ? word.slice(0, -1) : word))}
            >
              {(word, index) => (
                <div class={index() === 0 ? "word active" : "word"}>
                  <For each={Array.from(word)}>
                    {(letter) => <letter>{letter}</letter>}
                  </For>
                </div>
              )}
            </For>
          </div>
          <Show when={config().caretStyle !== "off"}>
            <div
              data-initial-caret
              class={cn(
                "pointer-events-none absolute rounded-(--roundness)",
                config().caretStyle === "underline" &&
                  "top-[1.25em] left-[0.3em] h-[0.1em] w-[0.5em] bg-caret",
                config().caretStyle === "block" &&
                  "top-[0.15em] left-[0.3em] -z-1 h-[1.2em] w-[0.6em] rounded-[0.05em] bg-caret",
                config().caretStyle === "outline" &&
                  "top-[0.15em] left-[0.3em] -z-1 h-[1.2em] w-[0.6em] rounded-[0.05em] border-[0.05em] border-caret bg-transparent",
                config().caretStyle === "carrot" &&
                  "top-[0.15em] left-[0.175em] h-[1.2em] w-[0.25em] bg-transparent bg-[url('/images/caret/carrot.png')] bg-contain bg-center bg-no-repeat",
                config().caretStyle === "banana" &&
                  "top-[0.15em] left-[-0.2em] h-[1.2em] w-[1em] bg-transparent bg-[url('/images/caret/banana.png')] bg-contain bg-center bg-no-repeat",
                (config().caretStyle === "default" ||
                  config().caretStyle === "monkey") &&
                  "top-[0.15em] left-[0.25em] h-[1.2em] w-[0.1em] bg-caret",
              )}
              style={
                caretLeft() === undefined ? undefined : { left: caretLeft() }
              }
            ></div>
          </Show>
        </div>
        <InitialKeymap snapshot={props.snapshot} />
        <Button
          variant="text"
          class={cn(
            "pointer-events-none col-[content] mx-auto mt-4 flex px-[2em] py-[1em] text-[1rem] pointer-coarse:min-h-11 pointer-coarse:min-w-11",
            config().quickRestart !== "off" && "hidden",
            "pointer-coarse:max-[778px]:block!",
          )}
          aria-label="Restart Test"
          fa={{ icon: "fa-redo-alt", fixedWidth: true }}
          tabIndex={-1}
          dataset={{ "aria-disabled": "true" }}
        />
      </div>
      <div></div>
    </div>
  );
}
