import {
  Accessor,
  createEffect,
  createResource,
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
  const [resource] = createResource(source, loader);
  let deferred = createDeferred();
  let settled = false;

  createEffect(() => {
    const state = resource.state;
    if (settled) {
      deferred = createDeferred();
      settled = false;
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
        return deferred.promise;
      },
    },
  ];
}
