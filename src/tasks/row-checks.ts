import type { Row } from "../page/page-api.js";

export type RowRules = { key?: string; required?: string[]; minRows?: number };
export type RowChanges = { added: Row[]; removed: Row[]; changed: { before: Row; after: Row }[] };

const isEmpty = (value: string | null | undefined) => value === undefined || value === null || value === "";
const identify = (row: Row, key?: string) => (key === undefined ? JSON.stringify(row) : row[key] ?? "");

export function findRowProblems(rows: Row[], { key, required = [], minRows = 0 }: RowRules): string[] {
  const problems: string[] = [];
  if (rows.length < minRows) problems.push(`expected at least ${minRows} rows, found ${rows.length}`);
  for (const column of new Set([...required, ...(key === undefined ? [] : [key])])) {
    const missing = rows.findIndex((row) => isEmpty(row[column]));
    if (missing >= 0) problems.push(`"${column}" is empty in ${rows.filter((row) => isEmpty(row[column])).length} rows, first in row ${missing + 1}`);
  }
  if (key !== undefined) {
    const groups = Map.groupBy(rows.filter((row) => !isEmpty(row[key])), (row) => row[key]!);
    const repeated = [...groups].filter(([, matches]) => matches.length > 1).map(([value]) => value);
    if (repeated.length) problems.push(`"${key}" repeats in ${repeated.length} values, such as "${repeated[0]}"`);
  }
  return problems;
}

export function compareRows(before: Row[], after: Row[], key?: string): RowChanges {
  const known = new Map(before.map((row) => [identify(row, key), row]));
  const current = new Map(after.map((row) => [identify(row, key), row]));
  return {
    added: after.filter((row) => !known.has(identify(row, key))),
    removed: before.filter((row) => !current.has(identify(row, key))),
    changed: [...current].flatMap(([id, row]) => {
      const previous = known.get(id);
      return previous && JSON.stringify(previous) !== JSON.stringify(row) ? [{ before: previous, after: row }] : [];
    }),
  };
}
