import { IsValidResponse } from "../types/validation";

type IsValidResponseOrFunction =
  | ((message: string) => IsValidResponse)
  | IsValidResponse;
export function remoteValidation<V, T>(
  call: (val: V) => Promise<{ status: number; data?: T; message: string }>,
  options?: {
    check?: (data: T) => IsValidResponse;
    on4xx?: IsValidResponseOrFunction;
  },
): (val: V) => Promise<IsValidResponse> {
  return async (val) => {
    const result = await call(val);
    if (result.status <= 299) {
      return options?.check?.(result.data as T) ?? true;
    }

    if (result.status > 499) {
      return "Server unavailable. Please try again later.";
    }

    const handler = options?.on4xx ?? result.message;
    return typeof handler === "function" ? handler(result.message) : handler;
  };
}
