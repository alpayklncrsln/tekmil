import type { Row } from "../page/page-api.js";

const AMOUNT = /^(?<before>[$€£₺]?)\s*(?<number>-?\d[\d.,]*)\s*(?<after>TL|TRY|USD|EUR|GBP|[$€£₺]?)$/;
const COMPARISON = /^(?<sign>[<>]=?)\s*(?<limit>.+)$/;
const DAY_FIRST = /^(?<day>\d{1,2})\.(?<month>\d{1,2})\.(?<year>\d{4})(?:\s+(?<time>\d{1,2}:\d{2}))?$/;
const YEAR_FIRST = /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})(?:[T\s](?<time>\d{2}:\d{2}))?/;
const BADLY_GROUPED = /^\d+([.,])\d+\1(?!\d{3}(?:\D|$))/;
const MIN_ROWS = 2;
const DECIMALS = 100;

const thousandsMarkOf = (unit: string) => (["$", "£", "USD", "GBP"].includes(unit) ? "," : ".");

function parseNumber(text: string, unit: string): number | undefined {
  if (BADLY_GROUPED.test(text)) return undefined;
  const marks = text.match(/[.,]/g) ?? [];
  if (!marks.length) return Number(text);
  const last = marks.at(-1)!;
  const [tail] = text.split(last).slice(-1);
  const isOnlyMark = new Set(marks).size === 1;
  const isThousands = tail.length === 3 && isOnlyMark && (marks.length > 1 || (unit !== "" && last === thousandsMarkOf(unit)));
  if (tail.length === 3 && !isThousands) return undefined;
  const whole = isThousands ? text : text.slice(0, text.lastIndexOf(last));
  const value = Number(whole.replace(/[.,]/g, "") + (isThousands ? "" : `.${tail || "0"}`));
  return Number.isFinite(value) ? value : undefined;
}

function readAmount(cell: string | null): { value: number; unit: string } | undefined {
  const { before, number, after } = AMOUNT.exec(cell?.trim() ?? "")?.groups ?? {};
  const unit = before || after || "";
  const value = number === undefined ? undefined : parseNumber(number, unit);
  return value === undefined ? undefined : { value, unit };
}

function readDate(cell: string | null): number | undefined {
  const text = cell?.trim() ?? "";
  const { year, month, day, time = "00:00" } = (DAY_FIRST.exec(text) ?? YEAR_FIRST.exec(text))?.groups ?? {};
  if (!year || Number(month) > 12 || Number(day) > 31) return undefined;
  return Date.UTC(Number(year), Number(month) - 1, Number(day), ...(time.split(":").map(Number) as [number, number]));
}

function readMeasure(cell: string | null): number | undefined {
  return readDate(cell) ?? readAmount(cell)?.value;
}

function compareMeasures(cell: string | null, sign: string, limit: string): boolean {
  const isDate = readDate(limit) !== undefined;
  const [measure, bound] = isDate ? [readDate(cell), readDate(limit)] : [readAmount(cell)?.value, readAmount(limit)?.value];
  if (measure === undefined || bound === undefined) return false;
  if (measure === bound) return sign.endsWith("=");
  return sign.startsWith("<") === measure < bound;
}

export function selectRows(rows: Row[], where: Record<string, string> = {}, sort?: string): Row[] {
  const fold = (text: string | null) => (text ?? "").replace(/[İIı]/g, "i").toLowerCase();
  const matches = (cell: string | null, wanted: string) => {
    const { sign, limit } = COMPARISON.exec(wanted)?.groups ?? {};
    return sign ? compareMeasures(cell, sign, limit) : fold(cell).includes(fold(wanted));
  };
  const chosen = rows.filter((row) => Object.entries(where).every(([column, wanted]) => matches(row[column], wanted)));
  if (!sort) return chosen;
  const isDescending = sort.startsWith("-") && !(sort in (rows[0] ?? {}));
  const column = isDescending ? sort.slice(1) : sort;
  const compare = (first: Row, second: Row) => {
    const [one, two] = [readMeasure(first[column]), readMeasure(second[column])];
    if (one !== undefined && two !== undefined) return one - two;
    if (one !== undefined || two !== undefined) return (one !== undefined ? -1 : 1) * (isDescending ? -1 : 1);
    return (first[column] ?? "").localeCompare(second[column] ?? "");
  };
  return chosen.toSorted((first, second) => (isDescending ? compare(second, first) : compare(first, second)));
}

function totalOf(cells: (string | null)[]): string | undefined {
  let total = 0;
  const units = new Set<string>();
  for (const cell of cells) {
    const amount = readAmount(cell);
    if (!amount) return undefined;
    units.add(amount.unit);
    total += amount.value;
  }
  if (units.size !== 1) return undefined;
  const [unit] = units;
  return `${Math.round(total * DECIMALS) / DECIMALS}${unit && ` ${unit}`}`;
}

export function describeTotals(rows: Row[], key?: string): string[] {
  if (rows.length < MIN_ROWS) return [];
  const totals = Object.keys(rows[0]).filter((column) => column !== key).flatMap((column) => {
    const total = totalOf(rows.map((row) => row[column] ?? null));
    return total === undefined ? [] : [`${column} ${total}`];
  });
  return totals.length ? [`totals: ${totals.join("; ")}`] : [];
}
