import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import * as z from "zod";

const OWNER_ONLY = 0o600;
const MAX_NAME_LENGTH = 60;
const FORBIDDEN_CHARACTERS = /[<>:"/\\|?*.\u0000-\u001f]/g;

const STAMP = /^\d{4}-\d\d-\d\d \d\d-\d\d-\d\d/;

const toFileName = (name: string) => name.replace(FORBIDDEN_CHARACTERS, "_").trim().slice(0, MAX_NAME_LENGTH).trim() || "data";

export const fileNameSchema = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u, "Use letters, numbers, spaces, - and _");

export class NamedFiles {
  readonly directory: string;

  constructor(directory: string, defaultFolder: string, private extension: string) {
    this.directory = directory || join(homedir(), ".tekmil", defaultFolder);
  }

  async write(name: string, content: string, encoding: BufferEncoding = "utf8"): Promise<string> {
    const path = this.locate(name);
    await mkdir(this.directory, { recursive: true });
    await writeFile(path, content, { encoding, mode: OWNER_ONLY });
    return path;
  }

  async writeNew(name: string, contents: Record<string, string | Uint8Array>): Promise<string> {
    const base = toFileName(name);
    const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "-").replace("T", " ");
    await mkdir(this.directory, { recursive: true });
    const [[claimed, first], ...others] = Object.entries(contents);
    for (let copy = 1; ; copy++) {
      const path = join(this.directory, `${base} ${stamp}${copy > 1 ? ` (${copy})` : ""}`);
      try {
        await writeFile(path + claimed, first, { mode: OWNER_ONLY, flag: "wx" });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
        throw error;
      }
      await Promise.all(others.map(([extension, content]) => writeFile(path + extension, content, { mode: OWNER_ONLY })));
      return path;
    }
  }

  async readEarlier(name: string, extension: string): Promise<string[]> {
    const base = `${toFileName(name)} `;
    const files = (await readdir(this.directory).catch(() => []))
      .filter((file) => file.startsWith(base) && file.endsWith(extension) && STAMP.test(file.slice(base.length)))
      .map((file) => file.slice(0, -extension.length));
    return files.sort().reverse().map((file) => join(this.directory, file + extension));
  }

  read(name: string, encoding: BufferEncoding = "utf8"): Promise<string | undefined> {
    return readFile(this.locate(name), encoding).catch(() => undefined);
  }

  async list(): Promise<string[]> {
    const files = await readdir(this.directory).catch(() => []);
    return files.filter((file) => file.endsWith(this.extension)).map((file) => file.slice(0, -this.extension.length));
  }

  private locate(name: string): string {
    return join(this.directory, `${fileNameSchema.parse(name)}${this.extension}`);
  }
}
