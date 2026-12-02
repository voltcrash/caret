import { createEffect, createRoot } from "solid-js";
import { expect, it } from "vite-plus/test";
import {
  beginLoaderBar,
  getLoaderBarSignal,
  withLoaderBar,
} from "../../src/ts/states/loader-bar";

it("tracks overlapping leases and instant visibility independently", async () => {
  expect(getLoaderBarSignal()).toBeNull();

  const releaseFirst = beginLoaderBar();
  expect(getLoaderBarSignal()).toEqual({ visible: true, instant: false });

  const releaseInstant = beginLoaderBar({ instant: true });
  expect(getLoaderBarSignal()).toEqual({ visible: true, instant: true });

  releaseFirst();
  releaseFirst();
  expect(getLoaderBarSignal()).toEqual({ visible: true, instant: true });

  releaseInstant();
  expect(getLoaderBarSignal()).toBeNull();

  await expect(
    withLoaderBar(async () => {
      expect(getLoaderBarSignal()).toEqual({ visible: true, instant: false });
      throw new Error("boom");
    }),
  ).rejects.toThrow("boom");
  expect(getLoaderBarSignal()).toBeNull();
});

it("batches instant lease transitions into a single reactive notification", () => {
  const seen: ReturnType<typeof getLoaderBarSignal>[] = [];
  const dispose = createRoot((dispose) => {
    createEffect(() => {
      seen.push(getLoaderBarSignal());
    });
    return dispose;
  });

  const release = beginLoaderBar({ instant: true });
  release();
  dispose();

  expect(seen).toEqual([null, { visible: true, instant: true }, null]);
});

it("releases leases immediately when their abort signal fires", () => {
  const controller = new AbortController();
  const release = beginLoaderBar({ signal: controller.signal });
  expect(getLoaderBarSignal()).toEqual({ visible: true, instant: false });

  controller.abort();
  expect(getLoaderBarSignal()).toBeNull();

  // Later explicit release and already-aborted acquires are no-ops.
  release();
  const noop = beginLoaderBar({ signal: controller.signal });
  expect(getLoaderBarSignal()).toBeNull();
  noop();
});

it("releases leases aborted synchronously by a reactive observer during acquisition", () => {
  const controller = new AbortController();
  const dispose = createRoot((dispose) => {
    createEffect(() => {
      if (getLoaderBarSignal()?.visible === true) {
        controller.abort();
      }
    });
    return dispose;
  });

  const release = beginLoaderBar({ signal: controller.signal });
  expect(getLoaderBarSignal()).toBeNull();
  release();
  dispose();
});
