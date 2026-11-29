import { createAppOwned, currentApplication } from "./application";

/**
 * A handle a mounted component publishes to imperative callers. Scoped to the
 * mounted application so remounts and tests never inherit stale handles, and
 * only the bound value can clear its own slot.
 */
export type Binding<T> = {
  get: () => T | undefined;
  /** Throws `message` when nothing is bound. */
  require: (message: string) => T;
  /** Publishes `value`; the returned release clears it if still current. */
  bind: (value: T) => () => void;
};

export function createBinding<T>(): Binding<T> {
  const slot = createAppOwned(() => ({ value: undefined as T | undefined }));
  return {
    get: () => (currentApplication() === undefined ? undefined : slot().value),
    require: (message) => {
      const value =
        currentApplication() === undefined ? undefined : slot().value;
      if (value === undefined) throw new Error(message);
      return value;
    },
    bind: (value) => {
      const entry = slot();
      entry.value = value;
      return () => {
        if (entry.value === value) delete entry.value;
      };
    },
  };
}
