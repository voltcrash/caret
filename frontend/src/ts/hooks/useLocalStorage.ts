import { createSignal, Accessor, Setter, onCleanup } from "solid-js";
import { LocalStorageWithSchema } from "../utils/local-storage-with-schema";

export type UseLocalStorageOptions<T> = {
  key: LocalStorageWithSchema<T>["key"];
  schema: LocalStorageWithSchema<T>["schema"];
  fallback: LocalStorageWithSchema<T>["fallback"];
  migrate?: LocalStorageWithSchema<T>["migrate"];
};

export function useLocalStorage<T>(
  options: UseLocalStorageOptions<T>,
): [Accessor<T>, Setter<T>] {
  const { key, schema, fallback, migrate } = options;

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

  return [value, setValue as Setter<T>];
}
