import { MinimumAccuracyCustomSchema } from "@caret/schemas/configs";
import { JSXElement } from "solid-js";

import { CustomThresholdSetting } from "./CustomThresholdSetting";

const MODES = ["off", "custom"] as const;

export function MinAcc(): JSXElement {
  return (
    <CustomThresholdSetting
      settingKey="minAcc"
      modeKey="minAcc"
      valueKey="minAccCustom"
      fallbackTitle="min accuracy"
      schema={MinimumAccuracyCustomSchema}
      modes={MODES}
      enableMode="custom"
    />
  );
}
