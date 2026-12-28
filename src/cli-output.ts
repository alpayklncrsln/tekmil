import type { RunRecord } from "./reporting/run-record.js";
import type { ReportData } from "./tasks/report.js";
import type { JobSummary } from "./tasks/saved-jobs.js";

const MAX_LINE_LENGTH = 1_000;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]+/g;

const toLine = (text: string) => text.replace(CONTROL_CHARACTERS, " ").slice(0, MAX_LINE_LENGTH);

function describeData(data: ReportData = {}): string[] {
  return Object.entries(data).flatMap(([name, content]) => {
    const [first = "", ...rest] = [content].flat().map((part) => toLine(typeof part === "string" ? part : JSON.stringify(part)));
    return [`  ${toLine(name)}: ${first}`, ...rest.map((line) => `    ${line}`)];
  });
}

export function describeRecord({ name, report: { status, progress, reason, data } }: RunRecord): string[] {
  return [toLine(`${status === "done" ? "PASS" : "FAIL"} ${name} ${progress}${reason ? ` - ${reason}` : ""}`), ...describeData(data)];
}

export function describeJob({ name, inputs, permission }: JobSummary): string {
  return `${name}${inputs.length ? ` (inputs: ${inputs.join(", ")})` : ""}${permission === "run" ? "" : ` [${permission}]`}`;
}
