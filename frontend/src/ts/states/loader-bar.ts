import { createAppSignalWithSetters } from "../hooks/createSignalWithSetters";
import { createAppSignal } from "../../app/state";
import { captureApplication } from "../../app/application";

type LoaderSignal = null | {
  visible: boolean;
  instant?: boolean;
};

const [legacyLoader, { showLoaderBar, hideLoaderBar }] =
  createAppSignalWithSetters<LoaderSignal>(null)({
    showLoaderBar: (set, instant: boolean = false) =>
      set({ visible: true, instant }),
    hideLoaderBar: (set) => set({ visible: false }),
  });
export { showLoaderBar, hideLoaderBar };
const [pending, setPending] = createAppSignal(0);
const [instantPending, setInstantPending] = createAppSignal(0);

export const getLoaderBarSignal = (): LoaderSignal =>
  pending() > 0
    ? { visible: true, instant: instantPending() > 0 }
    : legacyLoader();

export function beginLoaderBar(options?: { instant?: boolean }): () => void {
  const lease = captureApplication();
  const instant = options?.instant === true;
  let done = false;
  setPending((count) => count + 1);
  if (instant) setInstantPending((count) => count + 1);
  return () => {
    if (done) return;
    done = true;
    if (!lease.signal.aborted) {
      setPending((count) => count - 1);
      if (instant) setInstantPending((count) => count - 1);
    }
  };
}

export async function withLoaderBar<T>(
  task: () => Promise<T>,
  options?: { instant?: boolean },
): Promise<T> {
  const release = beginLoaderBar(options);
  try {
    return await task();
  } finally {
    release();
  }
}
