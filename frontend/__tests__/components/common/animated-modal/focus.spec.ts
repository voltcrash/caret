import { afterEach, describe, expect, it } from "vite-plus/test";

import { restoreModalFocus } from "../../../../src/ts/components/common/animated-modal/focus";

describe("restoreModalFocus", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  function setup(nonBlocking: boolean): HTMLButtonElement {
    const opener = document.createElement("button");
    const dialog = document.createElement("dialog");
    if (nonBlocking) dialog.dataset["nonBlocking"] = "";
    document.body.append(opener, dialog);
    dialog.open = true;
    return opener;
  }

  it("returns focus past an open non-blocking prompt", () => {
    const opener = setup(true);
    restoreModalFocus(opener, false);
    expect(document.activeElement).toBe(opener);
  });

  it("keeps focus inside another open blocking dialog", () => {
    const opener = setup(false);
    restoreModalFocus(opener, false);
    expect(document.activeElement).not.toBe(opener);
  });
});
