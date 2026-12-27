import { PdfFont } from "./pdf-font.js";
import { PdfFile, PdfLexer, PdfName, PdfOperator, type PdfDictionary, type PdfValue } from "./pdf-objects.js";

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const MAX_FORM_DEPTH = 8;
const SPACE_GAP = 0.15;
const LINE_GAP = 0.4;
const PARAGRAPH_GAP = 1.7;

const multiply = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [a * g + b * i, a * h + b * j, c * g + d * i, c * h + d * j, e * g + f * i + k, e * h + f * j + l];

class PageReader {
  private output = "";
  private end?: { x: number; y: number; size: number };
  private fonts = new Map<PdfDictionary, PdfFont>();

  constructor(private file: PdfFile) {}

  get text(): string {
    return this.output.replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  read(content: string, resources: PdfDictionary | undefined, base: Matrix = IDENTITY, depth = 0): void {
    const { file } = this;
    let page = base;
    const saved: Matrix[] = [];
    let line = IDENTITY;
    let matrix = IDENTITY;
    let font: PdfFont | undefined;
    let [size, leading, characterSpacing, wordSpacing, scale, rise] = [1, 0, 0, 0, 1, 0];

    const moveLine = (x: number, y: number) => { matrix = line = multiply([1, 0, 0, 1, x, y], line); };
    const show = (shown: PdfValue) => {
      if (typeof shown === "number") matrix = multiply([1, 0, 0, 1, -shown / 1_000 * size * scale, 0], matrix);
      if (typeof shown !== "string" || !font) return;
      for (const { text, width, isSpace } of font.decode(shown)) {
        const start = multiply([size * scale, 0, 0, size, 0, rise], multiply(matrix, page));
        const advance = (width / 1_000 * size + characterSpacing + (isSpace ? wordSpacing : 0)) * scale;
        matrix = multiply([1, 0, 0, 1, advance, 0], matrix);
        const stop = multiply(matrix, page);
        this.add(text, start, stop);
      }
    };

    const operators: Record<string, (numbers: number[], values: PdfValue[]) => void> = {
      q: () => { saved.push(page); },
      Q: () => { page = saved.pop() ?? page; },
      cm: (numbers) => { page = multiply(numbers as Matrix, page); },
      BT: () => { matrix = line = IDENTITY; },
      Tf: ([, points], [name]) => {
        if (name instanceof PdfName) font = this.findFont(resources, name.name);
        size = points;
      },
      TL: ([distance]) => { leading = distance; },
      Tc: ([distance]) => { characterSpacing = distance; },
      Tw: ([distance]) => { wordSpacing = distance; },
      Tz: ([percentage]) => { scale = percentage / 100; },
      Ts: ([distance]) => { rise = distance; },
      Td: ([x, y]) => moveLine(x, y),
      TD: ([x, y]) => {
        leading = -y;
        moveLine(x, y);
      },
      Tm: (numbers) => { matrix = line = numbers as Matrix; },
      "T*": () => moveLine(0, -leading),
      Tj: (_numbers, [text]) => show(text),
      TJ: (_numbers, [parts]) => { if (Array.isArray(parts)) parts.forEach(show); },
      "'": (_numbers, [text]) => {
        moveLine(0, -leading);
        show(text);
      },
      '"': ([words, characters], [, , text]) => {
        wordSpacing = words;
        characterSpacing = characters;
        moveLine(0, -leading);
        show(text);
      },
      Do: (_numbers, [name]) => { if (name instanceof PdfName && depth < MAX_FORM_DEPTH) this.readForm(resources, name.name, page, depth); },
    };

    let operands: PdfValue[] = [];
    for (const value of new PdfLexer(content)) {
      if (!(value instanceof PdfOperator)) operands.push(value);
      else {
        if (Object.hasOwn(operators, value.name)) operators[value.name](operands.map(Number), operands);
        operands = [];
      }
    }
  }

  private findFont(resources: PdfDictionary | undefined, name: string): PdfFont | undefined {
    const dictionary = this.file.dictionary(this.file.dictionary(resources?.get("Font"))?.get(name));
    if (!dictionary) return undefined;
    const font = this.fonts.get(dictionary) ?? new PdfFont(this.file, dictionary);
    this.fonts.set(dictionary, font);
    return font;
  }

  private readForm(resources: PdfDictionary | undefined, name: string, page: Matrix, depth: number): void {
    const reference = this.file.dictionary(resources?.get("XObject"))?.get(name);
    const subtype = this.file.resolve(this.file.dictionary(reference)?.get("Subtype"));
    if (!(subtype instanceof PdfName) || subtype.name !== "Form") return;
    const { dictionary, data } = this.file.stream(reference)!;
    const matrix = this.file.list(dictionary.get("Matrix")).map(Number);
    this.read(data, this.file.dictionary(dictionary.get("Resources")) ?? resources, matrix.length === 6 ? multiply(matrix as Matrix, page) : page, depth + 1);
  }

  private add(text: string, start: Matrix, stop: Matrix): void {
    const [x, y] = [start[4], start[5]];
    const size = Math.hypot(start[2], start[3]) || 1;
    if (this.end) {
      const drop = Math.abs(y - this.end.y);
      const gap = x - this.end.x;
      if (drop > Math.max(size, this.end.size) * LINE_GAP) this.output += drop > Math.max(size, this.end.size) * PARAGRAPH_GAP ? "\n\n" : "\n";
      else if (gap > size * SPACE_GAP || gap < -size) this.output += " ";
    }
    this.output += text;
    this.end = { x: stop[4], y, size };
  }
}

function* findPages(file: PdfFile, node: PdfDictionary | undefined, inherited?: PdfValue, seen = new Set<PdfDictionary>()): Generator<{ page: PdfDictionary; resources?: PdfDictionary }> {
  if (!node || seen.has(node)) return;
  seen.add(node);
  const resources = node.get("Resources") ?? inherited;
  if (!node.has("Kids")) yield { page: node, resources: file.dictionary(resources) };
  else for (const kid of file.list(node.get("Kids"))) yield* findPages(file, file.dictionary(kid), resources, seen);
}

export function readPdfPages(content: Buffer): string[] {
  const file = new PdfFile(content.toString("latin1"));
  return [...findPages(file, file.dictionary(file.root?.get("Pages")))].map(({ page, resources }) => {
    const reader = new PageReader(file);
    const contents = page.get("Contents");
    const parts = Array.isArray(file.resolve(contents)) ? file.list(contents) : [contents];
    reader.read(parts.map((part) => file.stream(part)?.data ?? "").join("\n"), resources);
    return reader.text;
  });
}
