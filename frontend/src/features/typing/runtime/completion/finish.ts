import { captureTypingRoute } from "../../scope";
import { getTypingLifecycle } from "#features/typing/state/test-lifecycle/controller.ts";
import { animateAsync } from "#shared/anim.ts";
import { updateClassNames } from "#shared/utils/cn.ts";
import { applyReducedMotion } from "#shared/utils/misc.ts";
import { getTypingTestElement } from "#features/typing/state/test-dom.ts";
import { isTestActive } from "#shared/states/test.ts";
import { getBailedOut } from "#features/typing/state/run-flags.ts";
import { getTestSession } from "../events/data";
import { captureCompletionSnapshot, type CompletionSnapshot } from "./snapshot";
import { prepareResultScreen } from "../../state/result";
import { resultFadeMs } from "./transition";
import * as TestUI from "../test/ui";
import * as TestTimer from "../test/timer";

/** Claim completion before native acknowledgement can synchronously notify again. */
export async function finish(difficultyFailed = false): Promise<void> {
  const lifecycle = getTypingLifecycle();
  const route = captureTypingRoute();
  if (
    !isTestActive() ||
    !route.isCurrent() ||
    !lifecycle.send({ type: "FINISH" })
  ) {
    return;
  }
  const now = performance.now();
  let snapshot: CompletionSnapshot | undefined;
  let work:
    | ReturnType<(typeof import("./completion.client"))["createCompletion"]>
    | undefined;
  const resume = async (): Promise<void> => {
    const operation = lifecycle.capture();
    const lease = {
      isCurrent: () => operation.isCurrent() && route.isCurrent(),
      signal: operation.signal,
    };
    try {
      if (lifecycle.state().phase === "completing.stopping") {
        TestTimer.clear();
        if (getBailedOut()) getTestSession().bailout(now);
        getTestSession().end(now);
        snapshot = captureCompletionSnapshot(getTestSession().finalize());
        TestUI.onTestFinish();
        operation.send("STOPPED");
      }
      if (lifecycle.state().phase === "completing.loading") {
        const [completion] = await operation.wait(
          Promise.all([
            import("./completion.client"),
            prepareResultScreen(),
            (async () => {
              await animateAsync(getTypingTestElement(), {
                opacity: 0,
                duration: applyReducedMotion(resultFadeMs),
              });
              if (!lease.isCurrent()) return;
              const element = getTypingTestElement();
              element.className = updateClassNames(
                element.className,
                "hidden",
                true,
              );
              operation.send("WORDS_HIDDEN");
            })(),
          ]),
          15_000,
        );
        if (!lease.isCurrent()) return;
        if (snapshot === undefined) {
          throw new Error("Completion snapshot is missing");
        }
        work ??= completion.createCompletion(snapshot, difficultyFailed);
        operation.send("COMPLETION_LOADED");
      }
      if (work === undefined) throw new Error("Completion work is missing");
      if (lifecycle.state().phase === "completing.building") {
        await operation.wait(work.build(lease), 15_000);
        if (!lease.isCurrent()) return;
        operation.send("RESULT_BUILT");
      }
      if (
        ["completing.presenting", "completing.revealing"].includes(
          lifecycle.state().phase,
        )
      ) {
        await operation.wait(
          work.present(lease, () => {
            operation.send("RESULT_READY");
          }),
          15_000,
        );
        if (!lease.isCurrent()) return;
        if (lifecycle.state().phase === "completing.presenting") {
          operation.send("RESULT_READY");
        }
        operation.send("PRESENTED");
      }
      // The caller may await the original save, but saving never gates the UI.
      await work.saved();
    } catch (error) {
      if (!lease.isCurrent()) return;
      TestTimer.clear();
      lifecycle.send({ type: "FAIL", error, token: operation.token });
    }
  };
  lifecycle.recoverWith(resume);
  await resume();
}

export async function retryCompletion(): Promise<void> {
  await getTypingLifecycle().retry();
}
