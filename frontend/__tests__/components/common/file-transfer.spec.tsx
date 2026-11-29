import { render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { Download, download } from "../../../src/ts/components/common/Download";
import {
  FilePicker,
  openFilePicker,
} from "../../../src/ts/components/common/FilePicker";

describe("Download and FilePicker components", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("defers object URL revocation after clicking the download anchor", () => {
    vi.useFakeTimers();
    const createUrl = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:test-url");
    const revokeUrl = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    const view = render(() => <Download />);
    try {
      download({ filename: "export.json", data: new Blob(["{}"]) });
      expect(createUrl).toHaveBeenCalledOnce();
      expect(click).toHaveBeenCalledOnce();
      expect(revokeUrl).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000);
      expect(revokeUrl).toHaveBeenCalledWith("blob:test-url");
    } finally {
      view.unmount();
    }
  });

  it("removes the file input when the user cancels the dialog", () => {
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(
      () => undefined,
    );
    const view = render(() => <FilePicker />);
    try {
      openFilePicker({
        accept: ".json",
        onFile: async (_file, cleanup) => {
          cleanup();
        },
      });
      const input = view.container.querySelector("input[type='file']");
      expect(input).not.toBeNull();

      input?.dispatchEvent(new Event("cancel"));
      expect(view.container.querySelector("input[type='file']")).toBeNull();
    } finally {
      view.unmount();
    }
  });
});
