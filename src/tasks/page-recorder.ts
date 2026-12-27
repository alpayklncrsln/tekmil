import type { Session } from "../browser/session.js";
import type { StepMoment } from "./recording.js";
import type { PageView } from "./report.js";
import type { RunControl, StepState } from "./run-control.js";
import type { Step } from "./steps.js";

export type StepView = { step: Step; page: PageView };

function describeMoment(step: Step, state: StepState, { currentStep: index, attemptGroups }: RunControl): StepMoment {
  const group = attemptGroups.find((candidate) => candidate.step === index);
  const failedAttempts = group?.failures.length ?? 0;
  const attempt = group && group.passed + failedAttempts + 1;
  return { step, index, state, failedAttempts, attempt: attempt && attempt <= group.total ? attempt : undefined };
}

async function recordView(session: Session, step: Step, control: RunControl): Promise<void> {
  try {
    control.stepViews.push({ step, page: { ...(await session.location()), view: await session.callPage("snapshot") } });
  } catch {
    return;
  }
}

export async function recordPage(session: Session, step: Step, control: RunControl): Promise<void> {
  await recordView(session, step, control);
  await control.recording?.capture(session, describeMoment(step, "done", control));
}

export async function recordFailure(session: Session, step: Step, control: RunControl, error: unknown, state: StepState = "failed"): Promise<void> {
  if ("repeat" in step) return;
  await control.recording?.captureFailure(session, describeMoment(step, state, control), error);
}
