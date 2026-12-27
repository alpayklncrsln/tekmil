import type { RunRecord } from "./run-record.js";

const escapeXml = (text: string) => text
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  .replace(/[<>&"']/g, (character) => `&#${character.charCodeAt(0)};`);
const toSeconds = (ms: number) => (ms / 1_000).toFixed(3);

function renderCase({ name, report, steps, durationMs }: RunRecord): string {
  const opening = `<testcase classname="tekmil" name="${escapeXml(name)}" time="${toSeconds(durationMs)}"`;
  if (report.status === "done") return `  ${opening}/>`;
  const details = steps.flatMap(({ label, problems }) => problems.map((problem) => `${label}\n${problem}`)).join("\n\n");
  return `  ${opening}><failure message="${escapeXml(report.reason ?? report.status)}">${escapeXml(details)}</failure></testcase>`;
}

export function renderJunit(records: RunRecord[]): string {
  const failures = records.filter(({ report }) => report.status !== "done").length;
  const total = records.reduce((sum, { durationMs }) => sum + durationMs, 0);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="tekmil" tests="${records.length}" failures="${failures}" time="${toSeconds(total)}">`,
    ...records.map(renderCase),
    "</testsuite>",
    "",
  ].join("\n");
}
