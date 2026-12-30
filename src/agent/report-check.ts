import type { Progress } from "./run-notes.js";

const STATUS = /^\W*status\W+(done|unsure|stopped)\b/im;

export function findProblems(report: string, { path, hasRuns, unfinished }: Progress): string[] {
  const status = STATUS.exec(report)?.[1]?.toLowerCase();
  return [
    ...(status ? [] : ["The report has no line \"Status: done\", \"Status: unsure\" or \"Status: stopped\"."]),
    ...(status === "done" && !hasRuns ? ["The report says done, but no `run` was made."] : []),
    ...(status === "done" && unfinished.length ? [`The report says done, but the last run did not finish in session ${unfinished.join(", ")}.`] : []),
    ...(hasRuns && !report.includes(path) ? [`The report does not name the notes: ${path}`] : []),
  ];
}
