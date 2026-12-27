import type { Session } from "../browser/session.js";
import { Interruption, PauseRequest } from "../shared/interruption.js";
import { recordFailure, recordPage } from "./page-recorder.js";
import { StepError } from "./report.js";
import type { RunControl } from "./run-control.js";
import type { StepContext } from "./step-handlers.js";
import type { Step } from "./steps.js";

export type Perform = (session: Session, step: Step, context: StepContext) => Promise<void>;

export async function resumable<T>(control: RunControl, job: () => Promise<T>): Promise<T> {
  for (;;) {
    await control.waitUntilResumed();
    try {
      return await job();
    } catch (error) {
      if (!(error instanceof PauseRequest) || control.isCurrentBlocked) throw error;
    }
  }
}

export function performNested(session: Session, step: Step, context: StepContext, perform: Perform): Promise<void> {
  const { control } = context;
  return resumable(control, async () => {
    await control.holdForViewer();
    await session.performOnce(() => perform(session, step, context));
    await recordPage(session, step, control);
  });
}

export async function performAll(session: Session, steps: Step[], context: StepContext, perform: Perform): Promise<void> {
  for (const [index, step] of steps.entries()) {
    try {
      await performNested(session, step, context, perform);
    } catch (error) {
      if (error instanceof Interruption) throw error;
      await recordFailure(session, step, context.control, error);
      if (error instanceof Error) error.message = `Step ${index + 1}: ${error.message}`;
      throw error instanceof Error ? error : new StepError(String(error));
    }
  }
}
