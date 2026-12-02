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
  source: Accessor<TSource | false | null | undefined>,
  loader: (source: TSource) => Promise<TData>,
): [Resource<TData>, { readonly promise: Promise<void> }] {
  const currentSource = createMemo(() => source());
  const [resource] = createResource(currentSource, loader);
  let trackedSource = untrack(currentSource);
  let deferred = createDeferred();
  let status: "pending" | "resolved" | "rejected" = "pending";

  const resetForSource = (
    current: TSource | false | null | undefined,
  ): void => {
    if (Object.is(current, trackedSource)) return;
    trackedSource = current;
    // Solid's createResource does not fetch for undefined/null/false sources,
    // so a resolved promise stays settled while a rejected one must clear
    // before the batch flushes back to ready or unresolved.
    const fetches =
      current !== undefined && current !== null && current !== false;
    if (status === "rejected" || (status === "resolved" && fetches)) {
      deferred = createDeferred();
      status = "pending";
    }
  };

  createEffect(() => {
    resetForSource(currentSource());
    const state = resource.state;
    if (state === "pending" || state === "refreshing") {
      if (status !== "pending") {
        deferred = createDeferred();
        status = "pending";
      }
      return;
    }
    if (state === "ready") {
      if (status === "rejected") {
        deferred = createDeferred();
      }
      status = "resolved";
      deferred.resolve();
    } else if (state === "errored") {
      if (status === "resolved") {
        deferred = createDeferred();
      }
      status = "rejected";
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
