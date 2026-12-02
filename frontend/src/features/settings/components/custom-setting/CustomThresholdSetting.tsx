import type { Config } from "@caret/schemas/configs";
import type { z } from "zod";

import { createForm } from "@tanstack/solid-form";
import { For, JSXElement } from "solid-js";

import { Button } from "#shared/components/common/Button.tsx";
import { InputField } from "#shared/components/ui/form/InputField.tsx";
import { fromSchema } from "#shared/components/ui/form/utils.ts";
import { configMetadata } from "#shared/config/metadata.tsx";
import { setConfig } from "#shared/config/setters.ts";
import { getConfig } from "#shared/config/store.ts";

import { useSavedIndicator } from "../../hooks/useSavedIndicator";
import { SearchableSetting } from "../SearchableSetting";

type ThresholdModeKey = "minWpm" | "minAcc" | "minBurst";
type ThresholdValueKey =
  | "minWpmCustomSpeed"
  | "minAccCustom"
  | "minBurstCustomSpeed";

type CustomThresholdSettingProps<M extends ThresholdModeKey> = {
  settingKey: "minSpeed" | "minAcc" | "minBurst";
  modeKey: M;
  valueKey: ThresholdValueKey;
  fallbackTitle: string;
  schema: z.ZodType<number>;
  modes: readonly Config[M][];
  enableMode: Config[M];
};

export function CustomThresholdSetting<M extends ThresholdModeKey>(
  props: CustomThresholdSettingProps<M>,
): JSXElement {
  const savedIndicator = useSavedIndicator();

  const makeValues = (): Record<ThresholdValueKey, number> =>
    ({
      [props.valueKey]: getConfig[props.valueKey],
    }) as Record<ThresholdValueKey, number>;

  const form = createForm(() => ({
    defaultValues: makeValues(),
    onSubmit: ({ value }) => {
      const next = value[props.valueKey];
      if (next === getConfig[props.valueKey]) return;
      if (getConfig[props.modeKey] === "off") {
        setConfig(props.modeKey, props.enableMode);
      }
      savedIndicator.flash();
      setConfig(props.valueKey, next);
    },
  }));

  const title = () =>
    configMetadata[props.modeKey].displayString ?? props.fallbackTitle;

  return (
    <SearchableSetting
      key={props.settingKey}
      resetKeys={[props.valueKey, props.modeKey]}
      onReset={() => form.reset(makeValues())}
      title={title()}
      fa={configMetadata[props.modeKey].fa}
      description={configMetadata[props.modeKey].description}
      inputs={
        <div class="grid w-full gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void form.handleSubmit();
            }}
          >
            <form.Field
              name={props.valueKey}
              validators={{
                onChange: fromSchema(props.schema),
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
                    schema={props.schema}
                    placeholder={title()}
                    type="number"
                    resetToDefaultIfEmptyOnBlur
                  />
                  <savedIndicator.component />
                </div>
              )}
            />
          </form>
          <div
            class={
              props.modes.length === 3
                ? "grid grid-cols-3 gap-2"
                : "grid grid-cols-2 gap-2"
            }
          >
            <For each={props.modes}>
              {(mode) => (
                <Button
                  active={getConfig[props.modeKey] === mode}
                  onClick={() => {
                    if (getConfig[props.modeKey] === mode) return;
                    setConfig(props.modeKey, mode);
                  }}
                >
                  {mode}
                </Button>
              )}
            </For>
          </div>
        </div>
      }
    />
  );
}
