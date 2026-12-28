import { describeData, toLine } from "./reporting/data-lines.js";
import type { RunRecord } from "./reporting/run-record.js";
import type { JobSummary } from "./tasks/saved-jobs.js";

export function describeRecord({ name, report: { status, progress, reason, data } }: RunRecord): string[] {
  return [toLine(`${status === "done" ? "PASS" : "FAIL"} ${name} ${progress}${reason ? ` - ${reason}` : ""}`), ...describeData(data)];
}

export function describeJob({ name, inputs, permission }: JobSummary): string {
  return `${name}${inputs.length ? ` (inputs: ${inputs.join(", ")})` : ""}${permission === "run" ? "" : ` [${permission}]`}`;
}
