import type { Step } from "../tasks/steps.js";
import type { Run } from "./run-registry.js";
import { describeStep, type Language } from "./step-label.js";

export type RunTab = { id: number; title: string; state: string };

const readHost = (step: Step): string | undefined => ("goto" in step ? /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(step.goto)?.[1] : undefined);

const findHost = ({ steps }: Run): string | undefined => steps.map(readHost).findLast(Boolean);

function findTitle(runs: Run[], index: number, language: Language): string {
  const run = runs[index];
  const earlier = runs.slice(0, index).filter(({ session }) => session === run.session);
  return findHost(run) ?? earlier.map(findHost).findLast(Boolean) ?? describeStep(run.steps[0], language);
}

export function describeTabs(runs: Run[], language: Language): RunTab[] {
  return runs.map((run, index) => ({ id: run.id, title: findTitle(runs, index, language), state: run.outcome ?? run.control.progress.phase }));
}
