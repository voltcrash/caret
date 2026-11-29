import { createRoot } from "solid-js";
import { describe, expect, it } from "vite-plus/test";
import { bindMiscListeners } from "../../../../../src/features/typing/input/listeners/misc";

describe("misc input listeners", () => {
  it("prevents native copy, paste, select, and selectstart events", () => {
    const input = document.createElement("textarea");
    document.body.append(input);
    const dispose = createRoot((cleanup) => {
      bindMiscListeners(input);
      return cleanup;
    });
    try {
      for (const type of ["copy", "paste", "select", "selectstart"]) {
        const event = new Event(type, { cancelable: true });
        input.dispatchEvent(event);
        expect(event.defaultPrevented, type).toBe(true);
      }
    } finally {
      dispose();
      input.remove();
    }
  });
});
