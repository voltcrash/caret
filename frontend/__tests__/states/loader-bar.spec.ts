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
