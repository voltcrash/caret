import { MinimumBurstCustomSpeedSchema } from "@caret/schemas/configs";
import { JSXElement } from "solid-js";

import { CustomThresholdSetting } from "./CustomThresholdSetting";

const MODES = ["off", "fixed", "flex"] as const;

export function MinBurst(): JSXElement {
  return (
    <CustomThresholdSetting
      settingKey="minBurst"
      modeKey="minBurst"
      valueKey="minBurstCustomSpeed"
      fallbackTitle="min burst"
      schema={MinimumBurstCustomSpeedSchema}
      modes={MODES}
      enableMode="fixed"
    />
  );
}
