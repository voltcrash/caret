import { describe, expect, it } from "vite-plus/test";
import { BASE_CONFIGURATION } from "@caret/schemas/default-configuration";
import { calculateXp } from "../../../src/services/operations/result/xp";
import { completedEvent } from "../../__testData__/completed-event";

const xpConfiguration = { ...BASE_CONFIGURATION.users.xp, enabled: true };

describe("calculateXp", () => {
  it("awards no accuracy XP below 50% instead of going negative", async () => {
    const { xp, breakdown } = await calculateXp(
      completedEvent({ acc: 20 }),
      xpConfiguration,
      null,
      0,
      0,
    );
    expect(xp).toBe(0);
    expect(breakdown?.accPenalty).toBe(breakdown?.base);
  });
});
