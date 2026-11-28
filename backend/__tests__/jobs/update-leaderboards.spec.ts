import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import * as LeaderboardsDAL from "../../src/dal/leaderboards";
import * as Configuration from "../../src/init/configuration";
import { updateLeaderboards } from "../../src/jobs/update-leaderboards";

describe("updateLeaderboards job", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("skips updates when MAINTENANCE env flag is true", async () => {
    vi.stubEnv("MAINTENANCE", "true");
    const getConfig = vi.spyOn(Configuration, "getCachedConfiguration");
    const update = vi
      .spyOn(LeaderboardsDAL, "update")
      .mockResolvedValue(undefined as never);

    await updateLeaderboards();

    expect(getConfig).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
