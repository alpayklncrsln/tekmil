import type { RunControl } from "../tasks/run-control.js";
import type { Step } from "../tasks/steps.js";

export type Run = { id: number; steps: Step[]; control: RunControl; result?: object };

const MAX_REMEMBERED_RUNS = 5;

export class RunRegistry {
  private runs: Run[] = [];
  private nextId = 1;

  get latest(): Run | undefined {
    return this.runs.at(-1);
  }

  add(steps: Step[], control: RunControl): Run {
    const run = { id: this.nextId++, steps, control };
    this.runs = [...this.runs, run].slice(-MAX_REMEMBERED_RUNS);
    return run;
  }

  find(steps: Step[]): RunControl | undefined {
    const key = JSON.stringify(steps);
    return this.runs.findLast((run) => JSON.stringify(run.steps) === key)?.control;
  }

  noteIntervention(changesPage: boolean): void {
    this.runs.forEach(({ control }) => control.noteIntervention(changesPage));
  }
}
