import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { readSpreadsheet } from "../documents/spreadsheet.js";
import { parseCsv, renderCsv } from "../shared/csv.js";
import { NamedFiles } from "../shared/named-files.js";
import { StepError, type ReportData } from "./report.js";

export type InputRow = Record<string, string>;
export type RowResult = Record<string, string>;

const MAX_ROWS = 1_000;
const SECRET_COLUMN = /passw|parola|şifre|sifre|secret|token/i;

function decode(content: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    return new TextDecoder("windows-1254").decode(content);
  }
}

const READERS: Record<string, (content: Buffer) => InputRow[]> = { ".csv": (content) => parseCsv(decode(content)), ".xlsx": readSpreadsheet };

export async function loadRows(file: string, wanted: string[], locate: (file: string) => string | Promise<string>): Promise<InputRow[]> {
  const read = READERS[extname(file).toLowerCase()];
  if (!read) throw new StepError("`from` takes a .csv or .xlsx file");
  const rows = read(await readFile(await locate(file)));
  if (!rows.length) throw new StepError(`"${file}" has no rows under its header`);
  if (rows.length > MAX_ROWS) throw new StepError(`"${file}" has ${rows.length} rows; at most ${MAX_ROWS} fit in one step`);
  const columns = Object.keys(rows[0]);
  const missing = wanted.filter((name) => !columns.includes(name));
  if (missing.length) throw new StepError(`"${file}" has no column ${missing.map((name) => `"${name}"`).join(", ")}`, columns);
  return rows;
}

export const describeResult = (row: InputRow, number: number, data: ReportData, reason = "done"): RowResult => ({
  ...row,
  ...Object.fromEntries(Object.entries(data).map(([name, content]) => [name, [content].flat().join(" | ")])),
  "tekmil row": String(number),
  "tekmil result": reason,
});

export async function saveResults(directory: string, file: string, results: RowResult[]): Promise<string> {
  const shown = results.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => !SECRET_COLUMN.test(column))));
  const files = new NamedFiles(directory, "data", "");
  return `${await files.writeNew(`${basename(file, extname(file))} results`, { ".csv": renderCsv(shown) })}.csv`;
}
