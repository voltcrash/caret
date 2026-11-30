import { lazy, type Component } from "solid-js";

import type { ModalId } from "../ts/states/modals";

export type LazyModal = {
  id: ModalId;
  Component: ReturnType<typeof lazy<Component>>;
};

/** A modal whose chunk loads on first open. */
export function lazyModal(
  id: ModalId,
  load: () => Promise<Component>,
): LazyModal {
  return { id, Component: lazy(async () => ({ default: await load() })) };
}
