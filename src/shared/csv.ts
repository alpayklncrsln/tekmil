const BYTE_ORDER_MARK = "\uFEFF";
const SEPARATORS = [",", ";", "\t"];
const LOOKS_LIKE_FORMULA = /^(?:[=@\t\r]|[+-](?![\d.,\s]*%?$))/;

function renderCell(value: string): string {
  const safe = LOOKS_LIKE_FORMULA.test(value) ? `'${value}` : value;
  return /[",;\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function renderCsv(rows: Record<string, string | null>[]): string {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const lines = [columns, ...rows.map((row) => columns.map((column) => row[column] ?? ""))];
  return `${BYTE_ORDER_MARK}${lines.map((cells) => cells.map(renderCell).join(",")).join("\r\n")}\r\n`;
}

function splitCells(text: string, separator: string): string[][] {
  const lines: string[][] = [[""]];
  let isQuoted = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    const line = lines[lines.length - 1];
    if (isQuoted && character === '"' && text[index + 1] === '"') line[line.length - 1] += text[++index];
    else if (character === '"' && (isQuoted || line[line.length - 1] === "")) isQuoted = !isQuoted;
    else if (!isQuoted && character === separator) line.push("");
    else if (!isQuoted && character === "\n") lines.push([""]);
    else line[line.length - 1] += character;
  }
  return lines;
}

function findSeparator(header: string): string {
  const count = (separator: string) => header.split(separator).length;
  return SEPARATORS.reduce((best, separator) => (count(separator) > count(best) ? separator : best));
}

export function parseCsv(text: string): Record<string, string>[] {
  const content = text.replace(BYTE_ORDER_MARK, "").replace(/\r\n?/g, "\n");
  const [header, ...lines] = splitCells(content, findSeparator(content.split("\n", 1)[0]));
  const columns = header.map((column) => column.trim());
  return lines.filter((cells) => cells.some((cell) => cell.trim() !== ""))
    .map((cells) => Object.fromEntries(columns.map((column, index) => [column, cells[index]?.trim() ?? ""])));
}
