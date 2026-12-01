import { render } from "@solidjs/testing-library";
import { userEvent } from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vite-plus/test";

const { showModal } = vi.hoisted(() => ({ showModal: vi.fn() }));
vi.mock("../../../../src/ts/states/modals", () => ({ showModal }));

import { CommandPaletteButton } from "../../../../src/ts/components/layout/overlays/CommandPaletteButton";
import { setIsScreenshotting } from "../../../../src/ts/states/core";
import { setFocus } from "../../../../src/ts/states/test";

describe("CommandPaletteButton", () => {
  beforeEach(() => {
    showModal.mockClear();
    setFocus(false);
    setIsScreenshotting(false);
  });

  function renderButton(): HTMLButtonElement {
    const { getByRole } = render(() => <CommandPaletteButton />);
    return getByRole("button", { name: "Command palette" });
  }

  it("is a touch-only floating button", () => {
    const button = renderButton();

    expect(button.parentElement).toHaveClass(
      "fixed",
      "hidden",
      "pointer-coarse:grid",
    );
    expect(button).toHaveClass("rounded-full", "bg-main", "text-bg");
    expect(button.querySelector("i")).toHaveClass("fa-terminal");
  });

  it("opens the command palette on tap", async () => {
    const button = renderButton();

    await userEvent.click(button);

    expect(showModal).toHaveBeenCalledWith("Commandline");
  });

  it("hides while the test has focus", () => {
    const { container } = render(() => <CommandPaletteButton />);
    const button = container.querySelector("button");
    if (button === null) throw new Error("Missing palette button");
    expect(button).not.toHaveClass("opacity-0");

    setFocus(true);

    expect(button).toHaveClass("opacity-0");
    expect(button).toBeDisabled();
  });

  it("hides while a result screenshot is taken", () => {
    const button = renderButton();

    setIsScreenshotting(true);

    expect(button).toHaveClass("hidden");
    expect(button).not.toHaveClass("grid");
  });
});
