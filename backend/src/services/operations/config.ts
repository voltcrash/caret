import { PartialConfig, PartialConfigSchema } from "@caret/schemas/configs";
import { migrateConfig } from "@caret/web-shared/config/migrate";
import * as ConfigDAL from "../../dal/config";
import { ApiResponse } from "../../utils/api-response";
import ApiError from "../../utils/error";
import { GetConfigResponse } from "@caret/contracts/configs";
import type { ServiceContext, OperationInput } from "../context";

export async function getConfig(
  context: ServiceContext,
  _input: OperationInput,
): Promise<GetConfigResponse> {
  const { uid } = context.actor;
  const raw = (await ConfigDAL.getConfig(uid))?.config ?? null;
  if (raw === null) {
    return new ApiResponse("Configuration retrieved", null);
  }
  if (typeof raw === "object" && "config" in raw) {
    throw new ApiError(
      500,
      "Config data is not in the correct format. Please refresh the page or contact support.",
    );
  }
  const parsed = PartialConfigSchema.safeParse(raw);
  const data = parsed.success
    ? parsed.data
    : PartialConfigSchema.parse(migrateConfig({ ...(raw as object) }));

  return new ApiResponse("Configuration retrieved", data);
}

export async function saveConfig(
  context: ServiceContext,
  input: OperationInput<undefined, PartialConfig>,
): Promise<ApiResponse> {
  const config = input.body;
  const { uid } = context.actor;

  await ConfigDAL.saveConfig(uid, config);

  return new ApiResponse("Config updated", null);
}

export async function deleteConfig(
  context: ServiceContext,
  _input: OperationInput,
): Promise<ApiResponse> {
  const { uid } = context.actor;

  await ConfigDAL.deleteConfig(uid);
  return new ApiResponse("Config deleted", null);
}
