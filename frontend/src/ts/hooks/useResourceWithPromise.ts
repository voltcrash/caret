import {
  Accessor,
  createEffect,
  createMemo,
  createResource,
  untrack,
  type Resource,
} from "solid-js";

function createDeferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: () => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function useResourceWithPromise<TSource, TData>(
  source: Accessor<TSource>,
  loader: (source: TSource) => Promise<TData>,
): [Resource<TData>, { readonly promise: Promise<void> }] {
  const currentSource = createMemo(() => source());
  const [resource] = createResource(currentSource, loader);
  let trackedSource = untrack(currentSource);
  let deferred = createDeferred();
  let settled = false;

  const resetForSource = (current: TSource): void => {
    if (Object.is(current, trackedSource)) return;
    trackedSource = current;
    if (
      settled &&
      current !== undefined &&
      current !== null &&
      current !== false
    ) {
      deferred = createDeferred();
      settled = false;
    }
  };

  createEffect(() => {
    resetForSource(currentSource());
    const state = resource.state;
    if (state === "pending" || state === "refreshing") {
      if (settled) {
        deferred = createDeferred();
        settled = false;
      }
      return;
    }
    if (state === "ready") {
      settled = true;
      deferred.resolve();
    } else if (state === "errored") {
      settled = true;
      deferred.promise.catch(() => undefined);
      deferred.reject(new Error("failed to fetch resource"));
    }
  });

  return [
    resource,
    {
      get promise(): Promise<void> {
        resetForSource(untrack(currentSource));
        return deferred.promise;
      },
    },
  ];
}
