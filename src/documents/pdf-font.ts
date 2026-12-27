import { PdfName, PdfOperator, PdfLexer, type PdfDictionary, type PdfFile, type PdfValue } from "./pdf-objects.js";

export type Glyph = { text: string; width: number; isSpace: boolean };

const GLYPH_NAMES: Record<string, string> = {
  space: " ", exclam: "!", quotedbl: '"', numbersign: "#", dollar: "$", percent: "%", ampersand: "&", quotesingle: "'", quoteright: "’", quoteleft: "‘", parenleft: "(", parenright: ")",
  asterisk: "*", plus: "+", comma: ",", hyphen: "-", minus: "−", period: ".", slash: "/", colon: ":", semicolon: ";", less: "<", equal: "=", greater: ">", question: "?", at: "@",
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", bracketleft: "[", bracketright: "]", underscore: "_", bar: "|",
  braceleft: "{", braceright: "}", endash: "–", emdash: "—", bullet: "•", ellipsis: "…", quotedblleft: "“", quotedblright: "”", quotedblbase: "„", degree: "°", Euro: "€",
  fi: "fi", fl: "fl", ff: "ff", ffi: "ffi", ffl: "ffl", dotlessi: "ı", Idotaccent: "İ", Idot: "İ", germandbls: "ß", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", oslash: "ø", Oslash: "Ø",
};
const ACCENTS: Record<string, string> = { grave: "\u0300", acute: "\u0301", circumflex: "\u0302", tilde: "\u0303", dieresis: "\u0308", ring: "\u030a", cedilla: "\u0327", commaaccent: "\u0327", breve: "\u0306", caron: "\u030c", macron: "\u0304", ogonek: "\u0328", dotaccent: "\u0307" };
const DEFAULT_WIDTH = 500;
const DEFAULT_CID_WIDTH = 1_000;
const WINDOWS = new TextDecoder("windows-1252");

function nameToText(name: string): string {
  const base = name.split(".")[0];
  if (base in GLYPH_NAMES) return GLYPH_NAMES[base];
  const code = /^(?:uni|u)([\dA-F]{4,6})$/.exec(base);
  if (code) return String.fromCodePoint(parseInt(code[1], 16));
  const accented = /^([A-Za-z])([a-z]+)$/.exec(base);
  if (accented && accented[2] in ACCENTS) return (accented[1] + ACCENTS[accented[2]]).normalize("NFC");
  return base.length === 1 ? base : "";
}

const toNumber = (code: string) => [...code].reduce((sum, character) => sum * 256 + character.charCodeAt(0), 0);
const toText = (code: string) => Buffer.from(code, "latin1").swap16().toString("utf16le");

class CharacterMap {
  readonly texts = new Map<number, string>();
  codeLength = 0;

  constructor(source: string) {
    const operands: PdfValue[] = [];
    for (const value of new PdfLexer(source)) {
      if (!(value instanceof PdfOperator)) operands.push(value);
      else {
        this.apply(value.name, operands);
        operands.length = 0;
      }
    }
  }

  private apply(operator: string, operands: PdfValue[]): void {
    if (operator === "endcodespacerange") this.codeLength = Math.max(this.codeLength, ...operands.map((code) => (code as string).length));
    if (operator === "endbfchar") for (let index = 0; index + 1 < operands.length; index += 2) this.set(toNumber(operands[index] as string), operands[index + 1]);
    if (operator === "endbfrange") for (let index = 0; index + 2 < operands.length; index += 3) this.setRange(operands.slice(index, index + 3));
  }

  private set(code: number, text: PdfValue): void {
    if (typeof text === "string" && text.length % 2 === 0) this.texts.set(code, toText(text));
  }

  private setRange([from, to, target]: PdfValue[]): void {
    const [first, last] = [toNumber(from as string), toNumber(to as string)];
    for (let code = first; code <= last && code - first < 65_536; code++) {
      if (Array.isArray(target)) this.set(code, target[code - first] ?? null);
      else if (typeof target === "string") {
        const text = toText(target);
        this.texts.set(code, text.slice(0, -1) + String.fromCharCode(text.charCodeAt(text.length - 1) + code - first));
      }
    }
  }
}

export class PdfFont {
  private map?: CharacterMap;
  private isComposite: boolean;
  private widths = new Map<number, number>();
  private differences = new Map<number, string>();
  private defaultWidth = DEFAULT_WIDTH;

  constructor(private file: PdfFile, font: PdfDictionary) {
    const subtype = file.resolve(font.get("Subtype"));
    this.isComposite = subtype instanceof PdfName && subtype.name === "Type0";
    const source = file.stream(font.get("ToUnicode"));
    if (source) this.map = new CharacterMap(source.data);
    if (this.isComposite) this.readCompositeWidths(file.dictionary(file.list(font.get("DescendantFonts"))[0]));
    else this.readSimpleWidths(font);
    this.readDifferences(file.dictionary(font.get("Encoding")));
  }

  decode(content: string): Glyph[] {
    const length = this.isComposite ? 2 : 1;
    const glyphs: Glyph[] = [];
    for (let index = 0; index < content.length; index += length) {
      const code = toNumber(content.slice(index, index + length));
      glyphs.push({ text: this.textOf(code), width: this.widths.get(code) ?? this.defaultWidth, isSpace: length === 1 && code === 32 });
    }
    return glyphs;
  }

  private textOf(code: number): string {
    const mapped = this.map?.texts.get(code);
    if (mapped !== undefined) return mapped;
    if (this.isComposite) return "";
    return this.differences.get(code) ?? WINDOWS.decode(Uint8Array.of(code));
  }

  private readDifferences(encoding?: PdfDictionary): void {
    let code = 0;
    for (const value of this.file.list(encoding?.get("Differences"))) {
      if (typeof value === "number") code = value;
      else if (value instanceof PdfName) this.differences.set(code++, nameToText(value.name));
    }
  }

  private readSimpleWidths(font: PdfDictionary): void {
    const first = Number(this.file.resolve(font.get("FirstChar")) ?? 0);
    this.file.list(font.get("Widths")).forEach((width, index) => this.widths.set(first + index, Number(this.file.resolve(width))));
  }

  private readCompositeWidths(font?: PdfDictionary): void {
    this.defaultWidth = Number(this.file.resolve(font?.get("DW")) ?? DEFAULT_CID_WIDTH);
    const values = this.file.list(font?.get("W")).map((value) => this.file.resolve(value)!);
    for (let index = 0; index < values.length;) {
      const first = values[index] as number;
      const next = values[index + 1];
      if (Array.isArray(next)) {
        next.forEach((width, offset) => this.widths.set(first + offset, Number(width)));
        index += 2;
      } else {
        for (let code = first; code <= (next as number); code++) this.widths.set(code, values[index + 2] as number);
        index += 3;
      }
    }
  }
}
