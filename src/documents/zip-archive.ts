import { inflateRawSync } from "node:zlib";

const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const END_LENGTH = 22;
const MAX_COMMENT = 65_535;
const MAX_ENTRY_BYTES = 200_000_000;
const STORED = 0;

export class ZipArchive {
  private entries = new Map<string, { method: number; size: number; start: number }>();

  constructor(private content: Buffer) {
    const end = this.findEnd();
    let position = content.readUInt32LE(end + 16);
    for (let count = content.readUInt16LE(end + 10); count > 0; count--) {
      if (content.readUInt32LE(position) !== ENTRY_SIGNATURE) throw new Error("The archive is damaged");
      const nameLength = content.readUInt16LE(position + 28);
      const name = content.toString("utf8", position + 46, position + 46 + nameLength);
      this.entries.set(name, { method: content.readUInt16LE(position + 10), size: content.readUInt32LE(position + 20), start: content.readUInt32LE(position + 42) });
      position += 46 + nameLength + content.readUInt16LE(position + 30) + content.readUInt16LE(position + 32);
    }
  }

  read(name: string): string | undefined {
    const entry = this.entries.get(name);
    if (!entry) return undefined;
    const { content } = this;
    const start = entry.start + 30 + content.readUInt16LE(entry.start + 26) + content.readUInt16LE(entry.start + 28);
    const data = content.subarray(start, start + entry.size);
    return (entry.method === STORED ? data : inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES })).toString("utf8");
  }

  private findEnd(): number {
    const { content } = this;
    for (let position = content.length - END_LENGTH; position >= Math.max(0, content.length - END_LENGTH - MAX_COMMENT); position--) {
      if (content.readUInt32LE(position) === END_SIGNATURE) return position;
    }
    throw new Error("This is not an .xlsx file");
  }
}
