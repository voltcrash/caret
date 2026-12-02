import { batch, createRoot, createSignal } from "solid-js";
import { expect, it } from "vite-plus/test";
import { useResourceWithPromise } from "../../src/ts/hooks/useResourceWithPromise";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

it("tracks initial load, deferred reloads, same-batch source changes, and errors", async () => {
  await createRoot(async (dispose) => {
    try {
      const pending = new Map<string, Deferred<string>>();
      const [key, setKey] = createSignal<string | undefined>("first");
      const [resource, handle] = useResourceWithPromise(key, async (value) => {
        const next = deferred<string>();
        pending.set(value, next);
        return await next.promise;
      });

      let firstSettled = false;
      const firstPromise = handle.promise.then(() => {
        firstSettled = true;
        return;
      });
      await Promise.resolve();
      expect(firstSettled).toBe(false);

      pending.get("first")?.resolve("loaded:first");
      await firstPromise;
      expect(resource()).toBe("loaded:first");

      // Reload outside batch: handle.promise stays pending until the new fetch resolves.
      setKey("second");
      let secondSettled = false;
      const secondPromise = handle.promise.then(() => {
        secondSettled = true;
        return;
      });
      await Promise.resolve();
      expect(secondSettled).toBe(false);

      pending.get("second")?.resolve("loaded:second");
      await secondPromise;
      expect(resource()).toBe("loaded:second");

      // Reload inside the same Solid batch: handle.promise must not return the previous resolved promise.
      let thirdSettled = false;
      let thirdPromise!: Promise<void>;
      batch(() => {
        setKey("third");
        thirdPromise = handle.promise.then(() => {
          thirdSettled = true;
          return;
        });
      });
      await Promise.resolve();
      expect(thirdSettled).toBe(false);

      pending.get("third")?.resolve("loaded:third");
      await thirdPromise;
      expect(resource()).toBe("loaded:third");

      // Rejection propagates through handle.promise.
      setKey("bad");
      const badPromise = handle.promise;
      pending.get("bad")?.reject(new Error("boom"));
      await expect(badPromise).rejects.toThrow("failed to fetch resource");

      // Disabling a previously loaded resource after an error returns state to ready;
      // even when read in the same Solid batch, handle.promise must not return the stale rejection.
      let disabledPromise!: Promise<void>;
      batch(() => {
        setKey(undefined);
        disabledPromise = handle.promise;
      });
      expect(resource.state).toBe("ready");
      await expect(disabledPromise).resolves.toBeUndefined();
      await expect(handle.promise).resolves.toBeUndefined();
    } finally {
      dispose();
    }
  });
});
