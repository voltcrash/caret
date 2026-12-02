import { createSignal, Accessor, Setter, onCleanup } from "solid-js";
import { LocalStorageWithSchema } from "../utils/local-storage-with-schema";

export type UseLocalStorageOptions<T> = {
  key: LocalStorageWithSchema<T>["key"];
  schema: LocalStorageWithSchema<T>["schema"];
  fallback: LocalStorageWithSchema<T>["fallback"];
  migrate?: LocalStorageWithSchema<T>["migrate"];
  /** Sync changes across tabs via storage events. Default: true. */
  syncAcrossTabs?: boolean;
};

export function useLocalStorage<T>(
  options: UseLocalStorageOptions<T>,
): [Accessor<T>, Setter<T>] {
  const { key, schema, fallback, migrate, syncAcrossTabs = true } = options;

  const storage = new LocalStorageWithSchema({
    key,
    schema,
    fallback,
    migrate,
  });

  const [value, setValueInternal] = createSignal(storage.get());

  const setValue = (newValue: T | ((prev: T) => T)): T => {
    const resolvedValue =
      typeof newValue === "function"
        ? (newValue as (prev: T) => T)(value())
        : newValue;

    const success = storage.set(resolvedValue);
    if (success) {
      setValueInternal(() => resolvedValue);
    }
    return resolvedValue;
  };

  if (syncAcrossTabs) {
    const handleStorageChange = (e: StorageEvent): void => {
      if (e.key === key && e.newValue !== null) {
        console.debug(`LS ${key} Storage event detected from another tab`);
        try {
          const parsed = schema.parse(JSON.parse(e.newValue));
          setValueInternal(() => parsed);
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

  return [value, setValue as Setter<T>];
}
