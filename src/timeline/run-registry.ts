import type { RunControl } from "../tasks/run-control.js";
import type { Step } from "../tasks/steps.js";

export type Run = { id: number; steps: Step[]; control: RunControl; session?: string; result?: object; outcome?: string };

const MAX_REMEMBERED_RUNS = 50;
const MAX_PICTURED_RUNS = 5;

export class RunRegistry {
  runs: Run[] = [];
  private nextId = 1;

  get latest(): Run | undefined {
    return this.runs.at(-1);
  }

  add(steps: Step[], control: RunControl, session?: string): Run {
    const run = { id: this.nextId++, steps, control, session };
    this.runs = [...this.runs, run].slice(-MAX_REMEMBERED_RUNS);
    this.runs.slice(0, -MAX_PICTURED_RUNS).forEach((older) => older.control.evidence?.forget());
    return run;
  }

  get(id: number): Run | undefined {
    return this.runs.find((run) => run.id === id);
  }

  findRun(steps: Step[]): Run | undefined {
    const key = JSON.stringify(steps);
    return this.runs.findLast((run) => JSON.stringify(run.steps) === key);
  }

  find(steps: Step[]): RunControl | undefined {
    return this.findRun(steps)?.control;
  }

  noteIntervention(changesPage: boolean, target?: Run): void {
    this.runs.filter(({ session }) => session === target?.session).forEach(({ control }) => control.noteIntervention(changesPage));
  }
}
