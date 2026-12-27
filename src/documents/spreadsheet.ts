import { ZipArchive } from "./zip-archive.js";

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const DATE_FORMATS = [14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47];
const DAY_MS = 86_400_000;
const FIRST_DAY = Date.UTC(1899, 11, 30);
const FIRST_DAY_1904 = Date.UTC(1904, 0, 1);

const decode = (text: string) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (entity, hexadecimal, decimal, name) =>
  hexadecimal || decimal ? String.fromCodePoint(hexadecimal ? parseInt(hexadecimal, 16) : Number(decimal)) : ENTITIES[name] ?? entity);
const findAll = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}(\\s[^>]*?)?(?:/>|>([^]*?)</(?:\\w+:)?${tag}>)`, "g"))].map(([, attributes = "", content = ""]) => ({ attributes, content }));
const attribute = (attributes: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1];
const readRuns = (xml: string) => findAll(xml.replace(/<(?:\w+:)?rPh\b[^]*?<\/(?:\w+:)?rPh>/g, ""), "t").map(({ content }) => decode(content)).join("");

function columnOf(reference: string): number {
  return [.../^[A-Z]+/.exec(reference)![0]].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

function findDateStyles(styles: string): Set<number> {
  const custom = new Set(findAll(styles, "numFmt").filter(({ attributes }) => /[dmyhs]/i.test(decode(attribute(attributes, "formatCode") ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")))
    .map(({ attributes }) => Number(attribute(attributes, "numFmtId"))));
  const formats = findAll(findAll(styles, "cellXfs")[0]?.content ?? "", "xf").map(({ attributes }) => Number(attribute(attributes, "numFmtId")));
  return new Set(formats.flatMap((format, index) => (custom.has(format) || DATE_FORMATS.includes(format) ? [index] : [])));
}

function renderDate(value: number, firstDay: number): string {
  const [day, time] = new Date(firstDay + Math.round(value * DAY_MS / 1_000) * 1_000).toISOString().slice(0, 19).split("T");
  if (value < 1) return time.slice(0, 5);
  return time === "00:00:00" ? day : `${day} ${time.slice(0, 5)}`;
}

function findFirstSheet(archive: ZipArchive, workbook: string): string | undefined {
  const id = attribute(findAll(workbook, "sheet")[0]?.attributes ?? "", "r:id");
  const relation = findAll(archive.read("xl/_rels/workbook.xml.rels") ?? "", "Relationship").find(({ attributes }) => attribute(attributes, "Id") === id);
  const target = relation && attribute(relation.attributes, "Target");
  return archive.read(target?.startsWith("/") ? target.slice(1) : `xl/${target ?? "worksheets/sheet1.xml"}`);
}

export function readSpreadsheet(content: Buffer): Record<string, string>[] {
  const archive = new ZipArchive(content);
  const workbook = archive.read("xl/workbook.xml") ?? "";
  const sheet = findFirstSheet(archive, workbook);
  if (sheet === undefined) throw new Error("The workbook has no readable sheet");
  const shared = findAll(archive.read("xl/sharedStrings.xml") ?? "", "si").map(({ content: text }) => readRuns(text));
  const dateStyles = findDateStyles(archive.read("xl/styles.xml") ?? "");
  const firstDay = /date1904="(?:1|true)"/.test(workbook) ? FIRST_DAY_1904 : FIRST_DAY;

  const readCell = ({ attributes, content: cell }: { attributes: string; content: string }): string => {
    const type = attribute(attributes, "t");
    if (type === "inlineStr") return readRuns(cell);
    const value = decode(findAll(cell, "v")[0]?.content ?? "");
    if (type === "s") return shared[Number(value)] ?? "";
    if (type === "b") return value === "1" ? "TRUE" : "FALSE";
    if (type !== undefined && type !== "n") return value;
    if (value === "") return "";
    return dateStyles.has(Number(attribute(attributes, "s") ?? 0)) ? renderDate(Number(value), firstDay) : String(Number(value));
  };

  const rows = findAll(sheet, "row").map(({ content: row }) => {
    const cells: string[] = [];
    for (const cell of findAll(row, "c")) cells[columnOf(attribute(cell.attributes, "r") ?? `${String.fromCharCode(65 + cells.length)}1`)] = readCell(cell).trim();
    return cells;
  }).filter((cells) => cells.some(Boolean));
  const [header = [], ...lines] = rows;
  const columns = [...header].flatMap((column, index) => (column ? [{ column, index }] : []));
  return lines.map((cells) => Object.fromEntries(columns.map(({ column, index }) => [column, cells[index] ?? ""])));
}
