import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import type { Session } from "../browser/session.js";
import { readSpreadsheet } from "../documents/spreadsheet.js";
import { parseCsv, renderCsv } from "../shared/csv.js";
import { NamedFiles } from "../shared/named-files.js";
import { findPlaceholders } from "../shared/placeholders.js";
import { StepError } from "./report.js";
import type { Step } from "./steps.js";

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

export async function loadRows(session: Session, file: string, steps: Step[]): Promise<InputRow[]> {
  const read = READERS[extname(file).toLowerCase()];
  if (!read) throw new StepError("`from` takes a .csv or .xlsx file");
  const rows = read(await readFile(await session.files.resolveUpload(file)));
  if (!rows.length) throw new StepError(`"${file}" has no rows under its header`);
  if (rows.length > MAX_ROWS) throw new StepError(`"${file}" has ${rows.length} rows; at most ${MAX_ROWS} fit in one step`);
  const columns = Object.keys(rows[0]);
  const missing = findPlaceholders(steps).filter((name) => name !== "attempt" && !columns.includes(name));
  if (missing.length) throw new StepError(`"${file}" has no column ${missing.map((name) => `"${name}"`).join(", ")}`, columns);
  return rows;
}

export async function saveResults(session: Session, file: string, results: RowResult[]): Promise<string> {
  const shown = results.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => !SECRET_COLUMN.test(column))));
  const files = new NamedFiles(session.settings.data.directory, "data", "");
  return `${await files.writeNew(`${basename(file, extname(file))} results`, { ".csv": renderCsv(shown) })}.csv`;
}
