import { cleanup, render, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const { stub, environment } = vi.hoisted(() => ({
  stub: (name: string) => () => <div data-stub={name} />,
  environment: { isDevelopment: false, devPrefetch: false },
}));
vi.mock("virtual:env-config", () => ({ envConfig: environment }));

vi.mock(
  "../../../../../src/features/typing/components/result/ResultStats",
  () => ({
    ResultStats: stub("stats"),
  }),
);
vi.mock(
  "../../../../../src/features/typing/components/result/ResultChart",
  () => ({
    ResultChart: stub("chart"),
  }),
);
vi.mock(
  "../../../../../src/features/typing/components/result/ResultWordsHistory",
  () => ({ ResultWordsHistory: stub("history") }),
);
vi.mock(
  "../../../../../src/features/typing/components/result/ResultReplay",
  () => ({
    ResultReplay: stub("replay"),
  }),
);
vi.mock(
  "../../../../../src/features/typing/components/result/ResultButtons",
  () => ({
    ResultButtons: stub("buttons"),
  }),
);
vi.mock(
  "../../../../../src/features/typing/components/result/ResultLoginTip",
  () => ({
    ResultLoginTip: stub("logintip"),
  }),
);
vi.mock(
  "../../../../../src/features/typing/components/result/ResultWatermark",
  () => ({
    ResultWatermark: stub("watermark"),
  }),
);

import { Result } from "../../../../../src/features/typing/components/result/Result";
import {
  getResultElement,
  getResultWrapperElement,
  setResultState,
} from "../../../../../src/features/typing/state/result";
import { setIsScreenshotting } from "../../../../../src/ts/states/core";
import { resetTypingLifecycle } from "../../../../__harness__/typing-lifecycle";

describe("Result", () => {
  afterEach(() => {
    cleanup();
    setResultState({ noStress: false, stats: undefined });
    setIsScreenshotting(false);
    resetTypingLifecycle();
    environment.isDevelopment = false;
    environment.devPrefetch = false;
  });

  it("renders the result layout and exposes its elements", () => {
    const { container } = render(() => <Result />);
    const result = container.querySelector("#result");
    expect(result).toHaveClass("hidden");
    expect(result).toHaveAttribute("tabindex", "-1");
    expect(getResultElement()).toBe(result);
    expect(getResultWrapperElement()).toBe(result?.querySelector(".wrapper"));
    expect(
      [...container.querySelectorAll("[data-stub]")].map((e) =>
        e.getAttribute("data-stub"),
      ),
    ).toEqual([
      "stats",
      "history",
      "replay",
      "buttons",
      "logintip",
      "watermark",
    ]);
    expect(
      container.querySelector(".bottom [data-stub=history]"),
    ).not.toBeNull();
  });

  it("loads the chart during the first test and keeps it mounted afterward", async () => {
    const { container } = render(() => <Result />);
    expect(container.querySelector("[data-stub=chart]")).toBeNull();
    resetTypingLifecycle("running");
    await waitFor(() =>
      expect(container.querySelector("[data-stub=chart]")).not.toBeNull(),
    );
    const chart = container.querySelector("[data-stub=chart]");
    resetTypingLifecycle();
    expect(container.querySelector("[data-stub=chart]")).toBe(chart);
  });

  it("mounts the chart when a result becomes visible without warmup", async () => {
    environment.isDevelopment = true;
    const { container } = render(() => <Result />);
    expect(container.querySelector("[data-stub=chart]")).toBeNull();
    resetTypingLifecycle("result");
    await waitFor(() =>
      expect(container.querySelector("[data-stub=chart]")).not.toBeNull(),
    );
  });

  it.each([false, true])(
    "makes development chart warmup opt-in (%s)",
    async (enabled) => {
      environment.isDevelopment = true;
      environment.devPrefetch = enabled;
      const { container } = render(() => <Result />);
      resetTypingLifecycle("running");
      if (enabled) {
        await waitFor(() =>
          expect(container.querySelector("[data-stub=chart]")).not.toBeNull(),
        );
      } else {
        await Promise.resolve();
        expect(container.querySelector("[data-stub=chart]")).toBeNull();
      }
      resetTypingLifecycle("result");
      await waitFor(() =>
        expect(container.querySelector("[data-stub=chart]")).not.toBeNull(),
      );
    },
  );

  it("toggles noBalloons on the wrapper while screenshotting", () => {
    const { container } = render(() => <Result />);
    const wrapper = container.querySelector("#result .wrapper");
    expect(wrapper).not.toHaveClass("noBalloons");
    setIsScreenshotting(true);
    expect(wrapper).toHaveClass("noBalloons");
    setIsScreenshotting(false);
    expect(wrapper).not.toHaveClass("noBalloons");
  });

  it("shows the glarses mode check mark", () => {
    const { container } = render(() => <Result />);
    expect(container.querySelector(".noStressMessage")).toBeNull();
    setResultState("noStress", true);
    const message = container.querySelector("#result > .noStressMessage");
    expect(message?.querySelector("i")).toHaveClass("fa-check");
  });
});
