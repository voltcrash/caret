import { randomUUID } from "node:crypto";
import { isDevEnvironment } from "./misc";
import { ApiServerErrorType } from "@caret/contracts/util/api";

class ApiError extends Error implements ApiServerErrorType {
  status: number;
  errorId: string;
  uid?: string;

  constructor(status: number, message?: string, stack?: string, uid?: string) {
    super(message);
    this.status = status ?? 500;
    this.errorId = randomUUID();
    if (stack !== undefined) {
      this.stack = stack;
    }
    this.uid = uid;

    if (isDevEnvironment()) {
      this.message =
        (stack ?? "")
          ? `${String(message)}\nStack: ${String(stack)}`
          : String(message);
    } else {
      if ((stack ?? "") && this.status >= 500) {
        this.stack = `${this.message}\n${this.stack}`;
        this.message = `Internal Server Error ${this.errorId}`;
      } else {
        this.message = String(message);
      }
    }
  }
}

export default ApiError;
