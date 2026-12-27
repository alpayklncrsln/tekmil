import { inflateSync } from "node:zlib";

export class PdfName { constructor(readonly name: string) {} }
export class PdfReference { constructor(readonly id: number) {} }
export class PdfOperator { constructor(readonly name: string) {} }
export type PdfDictionary = Map<string, PdfValue>;
export type PdfStream = { dictionary: PdfDictionary; data: string };
export type PdfValue = null | boolean | number | string | PdfName | PdfReference | PdfOperator | PdfValue[] | PdfDictionary;

const SPACE = /[\0\t\n\f\r ]/;
const DELIMITER = /[()<>[\]{}/%]/;
const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
const END = Symbol("end");

export class PdfLexer {
  constructor(readonly text: string, public position = 0) {}

  read(): PdfValue | typeof END {
    this.skipSpace();
    const { text } = this;
    if (this.position >= text.length) return END;
    const character = text[this.position];
    if (character === "/") return this.readName();
    if (character === "(") return this.readString();
    if (character === "[") return this.readArray();
    if (text.startsWith("<<", this.position)) return this.readDictionary();
    if (character === "<") return this.readHexadecimal();
    if (DELIMITER.test(character)) {
      this.position += text.startsWith(">>", this.position) ? 2 : 1;
      return new PdfOperator(character);
    }
    return this.readWord();
  }

  * [Symbol.iterator](): Generator<PdfValue> {
    for (let value = this.read(); value !== END; value = this.read()) yield value;
  }

  private skipSpace(): void {
    for (;;) {
      while (SPACE.test(this.text[this.position] ?? "x")) this.position++;
      if (this.text[this.position] !== "%") return;
      while (this.position < this.text.length && !/[\r\n]/.test(this.text[this.position])) this.position++;
    }
  }

  private takeWord(): string {
    const start = this.position;
    while (this.position < this.text.length && !SPACE.test(this.text[this.position]) && !DELIMITER.test(this.text[this.position])) this.position++;
    return this.text.slice(start, this.position);
  }

  private readName(): PdfName {
    this.position++;
    return new PdfName(this.takeWord().replace(/#([\da-f]{2})/gi, (_match, code) => String.fromCharCode(parseInt(code, 16))));
  }

  private readWord(): PdfValue {
    const word = this.takeWord();
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) return this.readReference(word) ?? Number(word);
    if (word === "true" || word === "false") return word === "true";
    return word === "null" ? null : new PdfOperator(word);
  }

  private readReference(word: string): PdfReference | undefined {
    if (!/^\d+$/.test(word)) return undefined;
    const rest = /^\s+\d+\s+R(?![A-Za-z\d])/.exec(this.text.slice(this.position, this.position + 24));
    if (!rest) return undefined;
    this.position += rest[0].length;
    return new PdfReference(Number(word));
  }

  private readString(): string {
    let content = "";
    let depth = 1;
    for (this.position++; this.position < this.text.length; this.position++) {
      const character = this.text[this.position];
      if (character === "\\") content += this.readEscape();
      else {
        if (character === "(") depth++;
        if (character === ")" && --depth === 0) break;
        content += character;
      }
    }
    this.position++;
    return content;
  }

  private readEscape(): string {
    const octal = /^[0-7]{1,3}/.exec(this.text.slice(this.position + 1, this.position + 4));
    if (octal) {
      this.position += octal[0].length;
      return String.fromCharCode(parseInt(octal[0], 8) & 0xff);
    }
    const next = this.text[++this.position];
    if (next === "\r" && this.text[this.position + 1] === "\n") this.position++;
    return next === "\r" || next === "\n" ? "" : ESCAPES[next] ?? next;
  }

  private readHexadecimal(): string {
    const end = this.text.indexOf(">", this.position);
    const digits = this.text.slice(this.position + 1, end < 0 ? undefined : end).replace(/[^\da-f]/gi, "");
    this.position = end < 0 ? this.text.length : end + 1;
    return (digits.match(/..?/g) ?? []).map((pair) => String.fromCharCode(parseInt(pair.padEnd(2, "0"), 16))).join("");
  }

  private readUntil(closing: string): PdfValue[] {
    const values: PdfValue[] = [];
    for (let value = this.read(); value !== END && !(value instanceof PdfOperator && value.name === closing); value = this.read()) values.push(value);
    return values;
  }

  private readArray(): PdfValue[] {
    this.position++;
    return this.readUntil("]");
  }

  private readDictionary(): PdfDictionary {
    this.position += 2;
    const values = this.readUntil(">");
    const dictionary: PdfDictionary = new Map();
    for (let index = 0; index + 1 < values.length; index += 2) {
      const key = values[index];
      if (key instanceof PdfName) dictionary.set(key.name, values[index + 1]);
    }
    return dictionary;
  }
}

export class PdfFile {
  private objects = new Map<number, { value: PdfValue; start?: number }>();
  private trailers: PdfDictionary[] = [];

  constructor(private text: string) {
    if (!text.slice(0, 1_024).includes("%PDF-")) throw new Error("This is not a PDF file");
    this.readObjects();
    this.readTrailers();
    if (this.trailers.some((trailer) => trailer.has("Encrypt"))) throw new Error("This PDF is encrypted, so its text cannot be read");
    this.readCompressedObjects();
  }

  resolve(value: PdfValue | undefined): PdfValue | undefined {
    return value instanceof PdfReference ? this.objects.get(value.id)?.value : value;
  }

  dictionary(value: PdfValue | undefined): PdfDictionary | undefined {
    const resolved = this.resolve(value);
    return resolved instanceof Map ? resolved : undefined;
  }

  list(value: PdfValue | undefined): PdfValue[] {
    const resolved = this.resolve(value);
    return Array.isArray(resolved) ? resolved : resolved === undefined || resolved === null ? [] : [value!];
  }

  stream(value: PdfValue | undefined): PdfStream | undefined {
    const known = value instanceof PdfReference ? this.objects.get(value.id) : undefined;
    return known?.start !== undefined && known.value instanceof Map ? this.decode(known.value, known.start) : undefined;
  }

  get root(): PdfDictionary | undefined {
    const named = this.trailers.map((trailer) => this.dictionary(trailer.get("Root"))).filter((root) => root !== undefined).at(-1);
    return named ?? [...this.objects.values()].map(({ value }) => value).find((value): value is PdfDictionary => isOfType(value, "Catalog"));
  }

  private readObjects(): void {
    const header = /(?:^|[\s>])(\d+)\s+\d+\s+obj\b/g;
    for (let match = header.exec(this.text); match; match = header.exec(this.text)) {
      const lexer = new PdfLexer(this.text, header.lastIndex);
      const value = lexer.read();
      if (value === END) return;
      const stream = /^\s*stream\r?\n?/.exec(this.text.slice(lexer.position, lexer.position + 40));
      const start = stream ? lexer.position + stream[0].length : undefined;
      this.objects.set(Number(match[1]), { value, start });
      header.lastIndex = start === undefined ? lexer.position : this.findStreamEnd(value, start);
    }
  }

  private findStreamEnd(value: PdfValue, start: number): number {
    const length = value instanceof Map ? this.resolve(value.get("Length")) : undefined;
    if (typeof length === "number" && /^\s*endstream/.test(this.text.slice(start + length, start + length + 20))) return start + length;
    const end = this.text.indexOf("endstream", start);
    return end < 0 ? this.text.length : end;
  }

  private readTrailers(): void {
    for (const { index } of this.text.matchAll(/\btrailer\b/g)) {
      const value = new PdfLexer(this.text, index + "trailer".length).read();
      if (value instanceof Map) this.trailers.push(value);
    }
    for (const { value } of this.objects.values()) if (isOfType(value, "XRef")) this.trailers.push(value);
  }

  private readCompressedObjects(): void {
    for (const [id, { value }] of [...this.objects]) {
      if (!isOfType(value, "ObjStm")) continue;
      const { data } = this.stream(new PdfReference(id))!;
      const first = Number(this.resolve(value.get("First")));
      const numbers = data.slice(0, first).trim().split(/\s+/).map(Number);
      for (let index = 0; index + 1 < numbers.length; index += 2) {
        const content = new PdfLexer(data, first + numbers[index + 1]).read();
        if (content !== END && this.objects.get(numbers[index])?.start === undefined) this.objects.set(numbers[index], { value: content });
      }
    }
  }

  private decode(dictionary: PdfDictionary, start: number): PdfStream {
    const raw = this.text.slice(start, this.findStreamEnd(dictionary, start));
    const filters = this.list(dictionary.get("Filter")).map((filter) => this.resolve(filter)).map((filter) => (filter instanceof PdfName ? filter.name : ""));
    const data = filters.reduce((content, filter) => applyFilter(content, filter), raw);
    return { dictionary, data };
  }
}

function isOfType(value: PdfValue, type: string): value is PdfDictionary {
  const found = value instanceof Map ? value.get("Type") : undefined;
  return found instanceof PdfName && found.name === type;
}

function applyFilter(content: string, filter: string): string {
  if (filter === "FlateDecode" || filter === "Fl") return inflateSync(Buffer.from(content, "latin1"), { finishFlush: 2 }).toString("latin1");
  if (filter === "ASCIIHexDecode" || filter === "AHx") return Buffer.from(content.replace(/>[^]*$/, "").replace(/\s/g, ""), "hex").toString("latin1");
  if (filter === "ASCII85Decode" || filter === "A85") return decodeAscii85(content);
  throw new Error(`This PDF uses ${filter}, which cannot be read as text`);
}

function decodeAscii85(content: string): string {
  const clean = content.replace(/^\s*<~/, "").replace(/~>[^]*$/, "").replace(/\s/g, "").replaceAll("z", "!!!!!");
  return (clean.match(/.{1,5}/g) ?? []).map((group) => {
    const number = [...group.padEnd(5, "u")].reduce((sum, character) => sum * 85 + character.charCodeAt(0) - 33, 0);
    return [24, 16, 8, 0].map((shift) => String.fromCharCode(Math.floor(number / 2 ** shift) % 256)).slice(0, group.length - 1).join("");
  }).join("");
}
