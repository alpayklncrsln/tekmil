import { readFile } from "node:fs/promises";
import type { Session } from "../browser/session.js";
import { readPdfPages } from "../documents/pdf-text.js";
import { StepError, type ReportData } from "./report.js";
import type { Step } from "./steps.js";

type DocumentInput = Extract<Step, { document: unknown }>["document"];
type Passage = { page: number; text: string };

const DEFAULT_LENGTH = 3_000;
const MAX_PASSAGE = 1_500;

const simplify = (text: string) => text.replace(/[İIı]/g, "i").toLowerCase().replace(/-\n/g, "").replace(/\s+/g, " ");
const flatten = (text: string) => text.replace(/(\p{Ll})-\n(\p{Ll})/gu, "$1$2").replace(/\s+/g, " ").trim();

function choosePages(pages: string[], range?: string): Passage[] {
  const all = pages.map((text, index) => ({ page: index + 1, text }));
  if (range === undefined) return all;
  const [first, last = first] = range.split("-").map(Number);
  const chosen = all.slice(first - 1, last);
  if (!chosen.length) throw new StepError(`The document has only ${pages.length} pages`);
  return chosen;
}

function cutAround(text: string, wanted: string): string {
  if (text.length <= MAX_PASSAGE) return text;
  const start = Math.max(0, simplify(text).indexOf(wanted) - MAX_PASSAGE / 2);
  return `${start ? "…" : ""}${text.slice(start, start + MAX_PASSAGE)}…`;
}

function findPassages(pages: Passage[], find: string): Passage[] {
  const wanted = simplify(find).trim();
  return pages.flatMap(({ page, text }) => text.split("\n\n").filter((paragraph) => simplify(paragraph).includes(wanted))
    .map((paragraph) => ({ page, text: cutAround(flatten(paragraph), wanted) })));
}

function fit(passages: Passage[], maxLength: number): string[] {
  const lines: string[] = [];
  let left = maxLength;
  for (const [index, { page, text }] of passages.entries()) {
    if (left <= 0) return [...lines, `${passages.length - index} more; give \`find\`, \`pages\` or a larger \`maxLength\``];
    lines.push(`p. ${page}: ${text.length > left ? `${text.slice(0, left)}…` : text}`);
    left -= text.length;
  }
  return lines;
}

export async function readDocument(session: Session, { name, url, file, find, pages: range, maxLength = DEFAULT_LENGTH }: DocumentInput, data: ReportData): Promise<void> {
  const content = url === undefined ? await readFile(await session.files.resolveDocument(file!)) : await session.fetchFile(url);
  const pages = readPdfPages(content);
  const chosen = choosePages(pages, range).filter(({ text }) => text);
  if (!chosen.length) throw new StepError("The document has no text on these pages; it may be a scan");
  const passages = find === undefined ? chosen.map(({ page, text }) => ({ page, text: flatten(text) })) : findPassages(chosen, find);
  data[name] = [`${pages.length} pages`, ...(passages.length ? fit(passages, maxLength) : [`"${find}" was not found in the ${range === undefined ? "document" : "chosen pages"}`])];
}
