import { verifyCaptcha } from "../captcha";
import { atomicUser } from "../../../db/mutation";
import { isUniqueViolation } from "../../../db/client";
import * as UserDAL from "../../../dal/user";
import ApiError from "../../../utils/error";
import { ApiResponse } from "../../../utils/api-response";
import { deleteUserAccount } from "../../../services/user-deletion";
import * as AuthUtil from "../../../utils/auth";
import * as BlocklistDal from "../../../dal/blocklist";
import { addImportantLog } from "../../../dal/logs";
import {
  CheckNamePathParameters,
  CheckNameResponse,
  CreateUserRequest,
  UpdateUserNameRequest,
} from "@caret/contracts/users";
import { MILLISECONDS_IN_DAY } from "@caret/util/date-and-time";
import type { ServiceContext, OperationInput } from "../../context";

export async function createNewUser(
  context: ServiceContext,
  input: OperationInput<undefined, CreateUserRequest>,
): Promise<ApiResponse> {
  const { name, captcha } = input.body;
  const { email, uid } = context.actor;

  const existingUser = await UserDAL.exists(uid);
  if (existingUser) throw new ApiError(409, "Account already registered");

  // Expired challenges and verification outages can be retried in this session.
  await verifyCaptcha(captcha, "signup");

  // Profile conflicts must preserve the authenticated onboarding session.
  const normalizedEmail = email.toLowerCase();
  if (
    normalizedEmail.endsWith("@tidal.lol") ||
    normalizedEmail.endsWith("@selfbot.cc")
  ) {
    throw new ApiError(400, "Invalid domain");
  }

  const available = await UserDAL.isNameAvailable(name, uid);
  if (!available) {
    throw new ApiError(409, "Username unavailable");
  }

  const blocklisted = await BlocklistDal.contains({ name, email });
  if (blocklisted) {
    throw new ApiError(409, "Username or email blocked");
  }

  await UserDAL.addUser(name, email, uid, true);
  context.background(addImportantLog("user_created", {}, uid));

  return new ApiResponse("User created", null);
}
export async function deleteUser(
  context: ServiceContext,
  _input: OperationInput,
): Promise<ApiResponse> {
  const { uid } = context.actor;

  await deleteUserAccount(uid, context.configuration);

  context.background(addImportantLog("user_deleted", {}, uid));

  return new ApiResponse("User deleted", null);
}
export async function resetUser(
  context: ServiceContext,
  _input: OperationInput,
): Promise<ApiResponse> {
  const { uid } = context.actor;

  await atomicUser(uid, async () => {
    const user = await UserDAL.getPartialUser(uid, "reset user", [
      "banned",
      "email",
      "name",
    ]);
    if (user.banned) {
      throw new ApiError(403, "Banned users cannot reset their account");
    }
    await UserDAL.resetUser(uid);
    return user;
  });
  context.background(addImportantLog("user_reset", {}, uid));

  return new ApiResponse("User reset", null);
}
export async function updateName(
  context: ServiceContext,
  input: OperationInput<undefined, UpdateUserNameRequest>,
): Promise<ApiResponse> {
  const { uid } = context.actor;
  const { name } = input.body;

  const blocklisted = await BlocklistDal.contains({ name });
  if (blocklisted) {
    throw new ApiError(409, "Username blocked");
  }

  await atomicUser(uid, async () => {
    const user = await UserDAL.getPartialUser(uid, "update name", [
      "name",
      "banned",
      "needsToChangeName",
      "lastNameChange",
    ]);

    if (user.banned) {
      throw new ApiError(403, "Banned users cannot change their name");
    }

    if (
      !user?.needsToChangeName &&
      Date.now() - (user.lastNameChange ?? 0) < MILLISECONDS_IN_DAY * 30
    ) {
      throw new ApiError(409, "You can change your name once every 30 days");
    }

    await UserDAL.updateName(uid, name, user.name);

    await addImportantLog(
      "user_name_updated",
      `changed name from ${user.name} to ${name}`,
      uid,
    );
  }).catch((error: unknown) => {
    if (isUniqueViolation(error)) {
      throw new ApiError(409, "Username already taken", name);
    }
    throw error;
  });
  return new ApiResponse("User's name updated", null);
}
export async function checkName(
  context: ServiceContext,
  input: OperationInput<undefined, undefined, CheckNamePathParameters>,
): Promise<CheckNameResponse> {
  const { name } = input.params;
  const { uid } = context.actor;

  const available = await UserDAL.isNameAvailable(name, uid);

  return new ApiResponse("Check username", {
    available,
  });
}
export async function revokeAllTokens(
  context: ServiceContext,
  _input: OperationInput,
): Promise<ApiResponse> {
  const { uid } = context.actor;
  await AuthUtil.revokeTokensByUid(uid);
  await addImportantLog("user_tokens_revoked", "", uid);
  return new ApiResponse("All tokens revoked", null);
}
