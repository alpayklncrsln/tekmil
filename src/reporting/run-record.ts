import type { Session } from "../browser/session.js";
import { maskSecrets } from "../shared/mask.js";
import type { Report } from "../tasks/report.js";
import type { Recording } from "../tasks/recording.js";
import type { RunControl, StepState } from "../tasks/run-control.js";
import type { Step } from "../tasks/steps.js";
import { describeStep, type Language } from "../timeline/step-label.js";

export type RecordedStep = { label: string; state: StepState; durationMs: number; problems: string[] };
export type RunRecord = { name: string; report: Report; steps: RecordedStep[]; durationMs: number; screenshot?: string; recording?: Recording; video?: string };

export async function createRecord(name: string, steps: Step[], control: RunControl, report: Report, language: Language, session?: Session): Promise<RunRecord> {
  const { states, durations, attempts } = control.progress;
  const recorded = steps.map((step, index) => ({
    label: maskSecrets(describeStep(step, language)),
    state: states[index],
    durationMs: durations[index] ?? 0,
    problems: [
      ...(states[index] === "failed" && report.reason ? [report.reason] : []),
      ...attempts.filter((group) => group.step === index).flatMap(({ failures }) => failures.map(({ attempt, value, reason }) => `#${attempt} ${value === undefined ? "" : JSON.stringify(value)} ${reason}`)),
      ...control.errors.filter(({ step: source = 0 }) => source === index).map(({ details }) => details),
    ].map(maskSecrets),
  }));
  const screenshot = report.status === "done" ? undefined : await session?.captureScreenshot().catch(() => undefined);
  return { name, report, steps: recorded, durationMs: recorded.reduce((sum, { durationMs }) => sum + durationMs, 0), screenshot, recording: control.takeRecording() };
}
