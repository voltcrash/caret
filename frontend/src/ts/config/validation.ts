import { showErrorNotification } from "../states/notifications";
import { z } from "zod";
import * as Sentry from "../sentry";

export function invalid(
  key: string,
  val: unknown,
  customMessage?: string,
): void {
  let message = `Invalid value for ${key} (${val}). Please try to change this setting again.`;

  if (customMessage !== undefined) {
    message = `Invalid value for ${key} (${val}). ${customMessage}`;
  }

  showErrorNotification(message);
  console.error(message);
  void Sentry.captureException(new Error(message));
}

export function isConfigValueValid<T>(
  key: string,
  val: T,
  schema: z.ZodType<T>,
): boolean {
  const isValid = schema.safeParse(val).success;
  if (!isValid) invalid(key, val, undefined);

  return isValid;
}
