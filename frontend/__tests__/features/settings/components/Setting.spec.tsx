import { cleanup, render } from "@solidjs/testing-library";
import { createSignal } from "solid-js";
import { afterEach, expect, it } from "vite-plus/test";

import "../../../__harness__/mock-static";
import { Setting } from "../../../../src/features/settings/components/Setting";

afterEach(() => {
  cleanup();
});

function counted(name: string, counts: Record<string, number>) {
  return () => {
    counts[name] = (counts[name] ?? 0) + 1;
    return <span data-slot={name}>{name}</span>;
  };
}

it("builds each content slot once", () => {
  const counts: Record<string, number> = {};
  const description = counted("description", counts);
  const inputs = counted("inputs", counts);
  const wide = counted("wide", counts);
  const body = counted("body", counts);
  const view = render(() => (
    <Setting
      title="Slots"
      fa={{ icon: "fa-cog" }}
      showDeepLink={false}
      description={description()}
      inputs={inputs()}
      fullWidthInputs={wide()}
    >
      {body()}
    </Setting>
  ));
  expect(counts).toEqual({ description: 1, inputs: 1, wide: 1, body: 1 });
  for (const slot of ["description", "inputs", "wide", "body"]) {
    expect(view.container.querySelectorAll(`[data-slot=${slot}]`)).toHaveLength(
      1,
    );
  }
});

it("skips slots while disabled and builds them once enabled", () => {
  const counts: Record<string, number> = {};
  const inputs = counted("inputs", counts);
  const wide = counted("wide", counts);
  const [disabled, setDisabled] = createSignal(true);
  const view = render(() => (
    <Setting
      title="Slots"
      fa={{ icon: "fa-cog" }}
      showDeepLink={false}
      description=""
      inputs={inputs()}
      fullWidthInputs={wide()}
      disabled={disabled()}
      disabledDescription={<span data-slot="disabled">off</span>}
    />
  ));
  expect(counts).toEqual({});
  expect(view.container.querySelector("[data-slot=disabled]")).not.toBeNull();
  setDisabled(false);
  expect(counts).toEqual({ inputs: 1, wide: 1 });
  expect(view.container.querySelector("[data-slot=disabled]")).toBeNull();
});
