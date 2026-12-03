import type { ClientQuery } from "@caret/schemas/shared";
import * as UserDAL from "../../../dal/user";
import { atomicUser } from "../../../db/mutation";
import ApiError from "../../../utils/error";
import { ApiResponse } from "../../../utils/api-response";
import * as Dates from "date-fns";
import { UTCDateMini } from "@date-fns/utc";
import { CountByYearAndDay, TestActivity } from "@caret/schemas/users";
import { addImportantLog } from "../../../dal/logs";
import {
  GetCurrentTestActivityResponse,
  GetStreakResponse,
  GetTestActivityResponse,
  SetStreakHourOffsetRequest,
} from "@caret/contracts/users";
import type { ServiceContext, OperationInput } from "../../context";

export async function setStreakHourOffset(
  context: ServiceContext,
  input: OperationInput<ClientQuery, SetStreakHourOffsetRequest>,
): Promise<ApiResponse> {
  const { uid } = context.actor;
  const { hourOffset } = input.body;

  await atomicUser(uid, async () => {
    const user = await UserDAL.getPartialUser(
      uid,
      "update user profile",
      ["streak"],
      input.query?.client,
    );

    if (
      user.streak?.hourOffset !== undefined &&
      user.streak?.hourOffset !== null
    ) {
      throw new ApiError(403, "Streak hour offset already set");
    }

    await UserDAL.setStreakHourOffset(uid, hourOffset, input.query?.client);

    await addImportantLog("user_streak_hour_offset_set", { hourOffset }, uid);
  });

  return new ApiResponse("Streak hour offset set", null);
}
export function generateCurrentTestActivity(
  testActivity: CountByYearAndDay | undefined,
): TestActivity | undefined {
  const thisYear = Dates.startOfYear(new UTCDateMini());
  const lastYear = Dates.startOfYear(Dates.subYears(thisYear, 1));

  let thisYearData = testActivity?.[thisYear.getFullYear().toString()];
  let lastYearData = testActivity?.[lastYear.getFullYear().toString()];

  if (lastYearData === undefined && thisYearData === undefined) {
    return undefined;
  }

  lastYearData = lastYearData ?? [];
  thisYearData = thisYearData ?? [];

  // Pad a copy so lastYearData covers the full year without mutating the user.
  const missingDays = Dates.getDaysInYear(lastYear) - lastYearData.length;
  if (missingDays > 0) {
    lastYearData = [
      ...lastYearData,
      ...(new Array(missingDays).fill(undefined) as (number | null)[]),
    ];
  }
  //use enough days of the last year to have 372 days in total to always fill the first week of the graph
  lastYearData = lastYearData.slice(-372 + thisYearData.length);

  const lastDay = Dates.startOfDay(
    Dates.addDays(thisYear, thisYearData.length - 1),
  );

  return {
    testsByDays: [...lastYearData, ...thisYearData],
    lastDay: lastDay.valueOf(),
  };
}
export async function getTestActivity(
  context: ServiceContext,
  input: OperationInput<ClientQuery>,
): Promise<GetTestActivityResponse> {
  const { uid } = context.actor;
  const premiumFeaturesEnabled = context.configuration.users.premium.enabled;
  const user = await UserDAL.getPartialUser(
    uid,
    "testActivity",
    ["testActivity", "premium"],
    input.query?.client,
  );
  const userHasPremium = await UserDAL.checkIfUserIsPremium(uid, user);

  if (!premiumFeaturesEnabled) {
    throw new ApiError(503, "Premium features are disabled");
  }

  if (!userHasPremium) {
    throw new ApiError(503, "User does not have premium");
  }

  return new ApiResponse(
    "Test activity data retrieved",
    user.testActivity ?? null,
  );
}
export async function getCurrentTestActivity(
  context: ServiceContext,
  input: OperationInput<ClientQuery>,
): Promise<GetCurrentTestActivityResponse> {
  const { uid } = context.actor;

  const user = await UserDAL.getPartialUser(
    uid,
    "current test activity",
    ["testActivity"],
    input.query?.client,
  );
  const data = generateCurrentTestActivity(user.testActivity);
  return new ApiResponse("Current test activity data retrieved", data ?? null);
}
export async function getStreak(
  context: ServiceContext,
  input: OperationInput<ClientQuery>,
): Promise<GetStreakResponse> {
  const { uid } = context.actor;

  const user = await UserDAL.getPartialUser(
    uid,
    "streak",
    ["streak"],
    input.query?.client,
  );

  return new ApiResponse("Streak data retrieved", user.streak ?? null);
}
