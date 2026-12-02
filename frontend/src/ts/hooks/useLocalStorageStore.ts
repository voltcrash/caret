import { createEffect, onCleanup } from "solid-js";
import { createStore, reconcile, SetStoreFunction } from "solid-js/store";
import { LocalStorageWithSchema } from "../utils/local-storage-with-schema";

export type UseLocalStorageStoreOptions<T extends object> = {
  key: LocalStorageWithSchema<T>["key"];
  schema: LocalStorageWithSchema<T>["schema"];
  fallback: LocalStorageWithSchema<T>["fallback"];
  migrate?: LocalStorageWithSchema<T>["migrate"];
  /** Sync changes across tabs via storage events. Default: true. */
  syncAcrossTabs?: boolean;
};

export function useLocalStorageStore<T extends object>(
  options: UseLocalStorageStoreOptions<T>,
): [T, SetStoreFunction<T>] {
  const { key, schema, fallback, migrate, syncAcrossTabs = true } = options;

  const storage = new LocalStorageWithSchema({
    key,
    schema,
    fallback,
    migrate,
  });

  const [value, setValue] = createStore<T>(structuredClone(storage.get()));

  // Guard to prevent redundant persist during cross-tab sync
  let isSyncing = false;

  createEffect(() => {
    if (!isSyncing) {
      storage.set(value);
    }
  });

  if (syncAcrossTabs) {
    const handleStorageChange = (e: StorageEvent): void => {
      if (e.key === key && e.newValue !== null) {
        console.debug(`LS ${key} Storage event detected from another tab`);
        try {
          const parsed = schema.parse(JSON.parse(e.newValue));
          isSyncing = true;
          setValue(reconcile(parsed));
          isSyncing = false;
        } catch (error) {
          console.error(`LS ${key} Failed to parse storage event value`, error);
        }
      }
    };

    window.addEventListener("storage", handleStorageChange);
    onCleanup(() => {
      window.removeEventListener("storage", handleStorageChange);
    });
  }

  return [value, setValue];
}
