import type { Row } from "../page/page-api.js";

const SEPARATOR = /\s*[·•|;]\s*/;
const PAIR = /^(?<label>\p{L}[^:]{0,29}):\s*(?<value>.*)$/u;
const MIN_PAIRS = 2;

function readPairs({ text }: Row): Row | null {
  const parts = (text ?? "").split(SEPARATOR).map((part) => PAIR.exec(part)?.groups);
  if (parts.length < MIN_PAIRS || parts.some((part) => !part)) return null;
  const pairs = Object.fromEntries(parts.map((part) => [part!.label, part!.value]));
  return Object.keys(pairs).length === parts.length ? pairs : null;
}

export function tidyColumns(rows: Row[]): Row[] {
  const filled = Object.keys(rows[0]).filter((column) => rows.some((row) => row[column] !== null));
  const pairs = rows.map(readPairs);
  const labels = JSON.stringify(Object.keys(pairs[0] ?? {}));
  const isLabelled = pairs.every((pair) => pair !== null && JSON.stringify(Object.keys(pair)) === labels);
  const kept = filled.filter((column) => !isLabelled || column !== "text");
  return rows.map((row, index) => ({ ...Object.fromEntries(kept.map((column) => [column, row[column]])), ...(isLabelled && pairs[index]) }));
}
