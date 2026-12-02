import { batch } from "solid-js";

import { createAppSignal } from "../../app/state";
import { captureApplication } from "../../app/application";

type LoaderSignal = null | {
  visible: boolean;
  instant?: boolean;
};

const [pending, setPending] = createAppSignal(0);
const [instantPending, setInstantPending] = createAppSignal(0);

export const getLoaderBarSignal = (): LoaderSignal =>
  pending() > 0 ? { visible: true, instant: instantPending() > 0 } : null;

export function beginLoaderBar(options?: {
  instant?: boolean;
  signal?: AbortSignal;
}): () => void {
  const signal = options?.signal;
  if (signal?.aborted) return () => undefined;
  const lease = captureApplication();
  const instant = options?.instant === true;
  let done = false;
  const release = (): void => {
    if (done) return;
    done = true;
    signal?.removeEventListener("abort", release);
    if (!lease.signal.aborted) {
      batch(() => {
        setPending((count) => count - 1);
        if (instant) setInstantPending((count) => count - 1);
      });
    }
  };
  batch(() => {
    setPending((count) => count + 1);
    if (instant) setInstantPending((count) => count + 1);
  });
  signal?.addEventListener("abort", release, { once: true });
  return release;
}

export async function withLoaderBar<T>(
  task: () => Promise<T>,
  options?: { instant?: boolean; signal?: AbortSignal },
): Promise<T> {
  const release = beginLoaderBar(options);
  try {
    return await task();
  } finally {
    release();
  }
}
