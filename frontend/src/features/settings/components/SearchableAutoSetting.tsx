import { Config, ConfigKey, ConfigSchema } from "@caret/schemas/configs";
import { createForm } from "@tanstack/solid-form";
import { createMemo, For, on, JSXElement } from "solid-js";

import { Button } from "#shared/components/common/Button.tsx";
import { InputField } from "#shared/components/ui/form/InputField.tsx";
import { fromSchema } from "#shared/components/ui/form/utils.ts";
import {
  configMetadata,
  getOptionLabel,
  getOptionSearchKeywords,
  getVisibleOptions,
} from "#shared/config/metadata.tsx";
import { setConfig } from "#shared/config/setters.ts";
import { getConfig } from "#shared/config/store.ts";
import { cn } from "#shared/utils/cn.ts";

import { useSavedIndicator } from "../hooks/useSavedIndicator";
import { SearchableSetting } from "./SearchableSetting";
import { SettingsSearchMatch } from "./SettingsSearchMatch";

export function SearchableAutoSetting<T extends ConfigKey>(props: {
  key: T;
  inputs?: JSXElement;
  wide?: boolean;
  onOptionClick?: (value: Config[T]) => void;
}): JSXElement {
  // five or more options don't fit next to the description without wrapping
  // their labels, so they get a full-width row like explicitly wide settings
  const visibleOptions = createMemo(() => getVisibleOptions(props.key));
  const hasManyOptions = (): boolean => (visibleOptions()?.length ?? 0) >= 5;
  const isWide = (): boolean => props.wide === true || hasManyOptions();

  const numeric = createMemo(
    on(
      () => props.key,
      (key) => {
        if (ConfigSchema.shape[key].def.type !== "number") return undefined;
        const savedIndicator = useSavedIndicator();
        const form = createForm(() => ({
          defaultValues: {
            [props.key]: getConfig[props.key],
          } as Record<string, Config[ConfigKey]>,
          onSubmit: ({ value }) => {
            const val = value[props.key];
            if (val === getConfig[props.key]) return;
            savedIndicator.flash();
            setConfig(props.key, val as Config[T]);
          },
        }));

        return { form, savedIndicator };
      },
    ),
  );

  const autoInputs = () => {
    const numericField = numeric();
    if (numericField !== undefined) {
      const { form, savedIndicator } = numericField;
      return (
        <div class="grid w-full gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void form.handleSubmit();
            }}
          >
            <form.Field
              name={props.key}
              validators={{
                onChange: fromSchema<unknown>(ConfigSchema.shape[props.key]),
              }}
              listeners={{
                onBlur: () => {
                  void form.handleSubmit();
                },
              }}
              children={(field) => (
                <div class="relative">
                  <InputField
                    field={field}
                    schema={ConfigSchema.shape[props.key]}
                    placeholder={
                      configMetadata[props.key].displayString ?? props.key
                    }
                    type="number"
                    resetToDefaultIfEmptyOnBlur
                  />
                  <savedIndicator.component />
                </div>
              )}
            />
          </form>
        </div>
      );
    }

    const options = visibleOptions();

    if (options !== undefined) {
      return (
        <div
          class={cn(
            // min() keeps a track from exceeding narrow (320px) containers
            "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,4.5rem),1fr))] gap-2",
            // 4 options don't fit in one row of the input column, so use a 2x2
            // grid instead of leaving a single option on its own row
            options.length === 4 && "grid-cols-2",
            // labels stay on one line; rows fill up and stretch to full width
            hasManyOptions() && !props.wide && "flex flex-wrap",
            props.wide &&
              "grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,13.5rem),1fr))]",
          )}
        >
          <For each={options}>
            {(option) => (
              <Button
                aria-label={
                  getOptionLabel(props.key, option)
                    .replace(/\u2800/g, "")
                    .trim() ||
                  (typeof option === "boolean"
                    ? option
                      ? "on"
                      : "off"
                    : String(option))
                }
                aria-pressed={getConfig[props.key] === option}
                class={cn(
                  // 44px minimum tap target on touch screens
                  "min-w-0 pointer-coarse:min-h-11",
                  hasManyOptions() && !props.wide && "flex-1 whitespace-nowrap",
                )}
                active={getConfig[props.key] === option}
                onClick={() => {
                  if (getConfig[props.key] === option) return;
                  props.onOptionClick?.(option);
                  setConfig(props.key, option);
                }}
              >
                <SettingsSearchMatch text={getOptionLabel(props.key, option)} />
              </Button>
            )}
          </For>
        </div>
      );
    }
    return undefined;
  };

  return (
    <SearchableSetting
      key={props.key}
      title={configMetadata[props.key].displayString ?? props.key}
      fa={configMetadata[props.key].fa}
      description={configMetadata[props.key].description}
      extraSearchKeywords={getOptionSearchKeywords(props.key)}
      onReset={() =>
        numeric()?.form.reset({ [props.key]: getConfig[props.key] })
      }
      inputs={!isWide() ? autoInputs() : props.inputs}
      fullWidthInputs={isWide() ? (autoInputs() ?? props.inputs) : props.inputs}
    />
  );
}
