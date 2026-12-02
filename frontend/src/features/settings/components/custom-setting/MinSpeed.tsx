import { MinWpmCustomSpeedSchema } from "@caret/schemas/configs";
import { JSXElement } from "solid-js";

import { CustomThresholdSetting } from "./CustomThresholdSetting";

const MODES = ["off", "custom"] as const;

export function MinSpeed(): JSXElement {
  return (
    <CustomThresholdSetting
      settingKey="minSpeed"
      modeKey="minWpm"
      valueKey="minWpmCustomSpeed"
      fallbackTitle="min speed"
      schema={MinWpmCustomSpeedSchema}
      modes={MODES}
      enableMode="custom"
    />
  );
}
