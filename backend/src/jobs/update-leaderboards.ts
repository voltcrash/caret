import * as LeaderboardsDAL from "../dal/leaderboards";
import { getCachedConfiguration } from "../init/configuration";
import { envValue } from "../runtime/env";

export async function updateLeaderboards(): Promise<void> {
  if (envValue("MAINTENANCE") === "true") return;
  const { maintenance } = await getCachedConfiguration();
  if (maintenance) return;

  await LeaderboardsDAL.update("time", "60", "english");
  await LeaderboardsDAL.update("time", "15", "english");
}
