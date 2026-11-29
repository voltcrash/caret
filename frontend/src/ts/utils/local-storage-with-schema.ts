import { z, ZodType } from "zod";

type ZodIssue = z.core.$ZodIssue;
import { createAppOwned, currentApplication } from "#app/application.ts";
import { isZodError } from "@caret/util/zod";
import { showErrorNotification } from "../states/notifications";
import { tryCatchSync } from "@caret/util/trycatch";
import { parseWithSchema as parseJsonWithSchema } from "@caret/util/json";

type CacheSlot<T> = {
  cache?: T;
  storageDirty: boolean;
  serializedCache: string | undefined;
};

export class LocalStorageWithSchema<T> {
  private key: string;
  private schema: ZodType<T>;
  private fallback: T;
  private migrate?: (
    value: Record<string, unknown> | unknown[],
    zodIssues?: ZodIssue[],
  ) => T;
  private appSlot: () => CacheSlot<T>;
  private standaloneSlot: CacheSlot<T> = {
    storageDirty: false,
    serializedCache: undefined,
  };

  constructor(options: {
    key: string;
    schema: ZodType<T>;
    fallback: T;
    migrate?: (
      value: Record<string, unknown> | unknown[],
      zodIssues?: ZodIssue[],
    ) => T;
  }) {
    this.key = options.key;
    this.schema = options.schema;
    this.fallback = options.fallback;
    this.migrate = options.migrate;
    this.appSlot = createAppOwned<CacheSlot<T>>(() => ({
      storageDirty: false,
      serializedCache: undefined,
    }));
  }

  private slot(): CacheSlot<T> {
    return currentApplication() === undefined
      ? this.standaloneSlot
      : this.appSlot();
  }

  /** A private copy callers may mutate. */
  public get(): T {
    return structuredClone(this.load());
  }

  /**
   * Projects the validated value without cloning it. Hot paths reading one
   * field must not deep-copy large values (e.g. custom text) per call.
   * The projection must not mutate or retain mutable references.
   */
  public select<R>(project: (value: Readonly<T>) => R): R {
    return project(this.load());
  }

  private load(): T {
    const slot = this.slot();
    if (slot.cache !== undefined) {
      return slot.cache;
    }

    console.debug(`LS ${this.key} Getting value from localStorage`);
    const { data: value, error: readError } = tryCatchSync(() =>
      window.localStorage.getItem(this.key),
    );
    if (readError) {
      slot.storageDirty = true;
      console.error(`LS ${this.key} Storage unavailable: ${readError.message}`);
      slot.cache = this.fallback;
      return slot.cache;
    }

    if (value === null) {
      console.debug(`LS ${this.key} No value found, returning fallback`);
      slot.cache = this.fallback;
      return slot.cache;
    }

    let migrated = false;
    let { data: parsed, error } = tryCatchSync(() =>
      parseJsonWithSchema(value, this.schema, {
        fallback: this.fallback,
        migrate: (oldData, zodIssues) => {
          console.debug(`LS ${this.key} Schema validation failed`);
          migrated = true;
          if (this.migrate) {
            console.debug(
              `LS ${this.key} Migrating from old format to new format`,
            );
            slot.cache = this.migrate(oldData, zodIssues);
            return structuredClone(slot.cache);
          } else {
            console.debug(
              `LS ${this.key} No migration function provided, returning fallback`,
            );
            slot.cache = this.fallback;
            return structuredClone(slot.cache);
          }
        },
      }),
    );

    if (error) {
      console.error(
        `LS ${this.key} Failed to parse from localStorage: ${error.message}`,
      );
      this.repair(this.fallback);
      slot.cache = this.fallback;
      return slot.cache;
    }

    if (migrated || parsed === this.fallback) {
      console.debug(`LS ${this.key} Setting in localStorage`);
      this.repair(parsed as T);
    }

    console.debug(`LS ${this.key} Got value:`, parsed);
    slot.cache = parsed as T;
    return slot.cache;
  }

  private repair(data: T): void {
    const slot = this.slot();
    const { error } = tryCatchSync(() =>
      window.localStorage.setItem(this.key, JSON.stringify(data)),
    );
    slot.storageDirty = error !== null;
    if (error) {
      console.error(
        `LS ${this.key} Repair could not be persisted: ${error.message}`,
      );
    }
  }

  public set(data: T): boolean {
    try {
      const slot = this.slot();
      console.debug(`LS ${this.key} Parsing to set in localStorage`);
      const parsed = this.schema.parse(data);
      const newValue = JSON.stringify(parsed);
      slot.serializedCache ??= JSON.stringify(slot.cache);
      if (newValue !== slot.serializedCache || slot.storageDirty) {
        console.debug(`LS ${this.key} Setting in localStorage`);
        slot.cache = parsed;
        slot.serializedCache = newValue;
        slot.storageDirty = true;
        window.localStorage.setItem(this.key, newValue);
        slot.storageDirty = false;
      }
      return true;
    } catch (e) {
      let message = "Unknown error occurred";

      if (isZodError(e)) {
        console.error(e);
        // message = e.issues
        //   .map((i) => (i.message ? i.message : JSON.stringify(i)))
        //   .join(", ");
        message = "Schema validation failed";
      } else {
        if (
          e instanceof Error &&
          (e.name === "QuotaExceededError" ||
            e.message.includes("exceeded the quota"))
        ) {
          message =
            "Local storage is full. Please clear some space and try again.";
        }
      }

      const msg = `Failed to set ${this.key} in localStorage: ${message}`;
      console.error(msg);
      showErrorNotification(msg);

      return false;
    }
  }
}
