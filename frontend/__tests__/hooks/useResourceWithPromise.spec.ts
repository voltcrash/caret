import { createRoot, createSignal } from "solid-js";
import { expect, it } from "vite-plus/test";
import { useResourceWithPromise } from "../../src/ts/hooks/useResourceWithPromise";

it("tracks initial load, subsequent source reloads, and errors", async () => {
  await createRoot(async (dispose) => {
    try {
      const [key, setKey] = createSignal("first");
      const [resource, handle] = useResourceWithPromise(key, async (value) => {
        if (value === "bad") throw new Error("boom");
        return `loaded:${value}`;
      });

      await handle.promise;
      expect(resource()).toBe("loaded:first");

      setKey("second");
      await Promise.resolve();
      await handle.promise;
      expect(resource()).toBe("loaded:second");

      setKey("bad");
      await Promise.resolve();
      await expect(handle.promise).rejects.toThrow("failed to fetch resource");
    } finally {
      dispose();
    }
  });
});
