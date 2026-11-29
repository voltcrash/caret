import { createAppOwned } from "#app/application.ts";
import { appObject } from "#app/state.ts";
import { isCapsLockOn } from "@leonabcd123/modern-caps-lock";
import { getCharFromLayout } from "@caret/web-shared/layout-emulator";
import { showErrorNotification } from "#shared/states/notifications.ts";
import {
  inputLayoutObject,
  isInputLayoutErrored,
  waitForInputLayout,
} from "#features/typing/state/input-layout.ts";

const altGr = appObject(createAppOwned(() => ({ pressed: false })));

function emulateFromLayout(
  layout: NonNullable<ReturnType<typeof inputLayoutObject>>,
  event: KeyboardEvent,
): string | null {
  return getCharFromLayout(layout, {
    code: event.code,
    shift: event.shiftKey,
    altGr: altGr.pressed,
    capsLock: isCapsLockOn(),
    key: event.key,
  });
}

/**
 * Synchronously emulates when the layout is ready; returns `undefined` while
 * loading/refreshing, or `null` if the layout failed or no char maps.
 */
export function getCharFromEventSync(
  event: KeyboardEvent,
): string | null | undefined {
  try {
    if (isInputLayoutErrored()) {
      showErrorNotification("Failed to emulate event");
      return null;
    }
    const layout = inputLayoutObject();
    if (layout === undefined) return undefined;
    return emulateFromLayout(layout, event);
  } catch (e) {
    showErrorNotification("Failed to emulate event", { error: e });
    return null;
  }
}

export async function getCharFromEvent(
  event: KeyboardEvent,
): Promise<string | null> {
  try {
    const layout = await waitForInputLayout();
    return emulateFromLayout(layout, event);
  } catch (e) {
    showErrorNotification("Failed to emulate event", { error: e });
    return null;
  }
}

export function updateAltGrState(event: KeyboardEvent): void {
  const shouldHandleLeftAlt =
    event.code === "AltLeft" && navigator.userAgent.includes("Mac");
  if (event.code !== "AltRight" && !shouldHandleLeftAlt) return;
  if (event.type === "keydown") altGr.pressed = true;
  if (event.type === "keyup") altGr.pressed = false;
}

export function getIsAltGrPressed(): boolean {
  return altGr.pressed;
}

export function resetAltGrState(): void {
  altGr.pressed = false;
}
