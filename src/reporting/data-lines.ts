import type { ReportData } from "../tasks/report.js";

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]+/g;
const MAX_LINE_LENGTH = 1_000;

export const toLine = (text: string): string => text.replace(CONTROL_CHARACTERS, " ").slice(0, MAX_LINE_LENGTH);

export function describeData(data: ReportData = {}): string[] {
  return Object.entries(data).flatMap(([name, content]) => {
    const [first = "", ...rest] = [content].flat().map((part) => toLine(typeof part === "string" ? part : JSON.stringify(part)));
    return [`  ${toLine(name)}: ${first}`, ...rest.map((line) => `    ${line}`)];
  });
}
