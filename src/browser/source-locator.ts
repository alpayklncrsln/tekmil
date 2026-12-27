import { SourceMap } from "node:module";
import type { CodeFrame } from "./error-monitor.js";
import type { PageTarget } from "./page-target.js";

const MAX_RESOURCE_LENGTH = 30_000_000;
const DATA_URL = /^data:application\/json[^,]*,/;

function toPath(source: string, baseUrl: string): string {
  const { protocol, pathname } = new URL(source, URL.canParse(baseUrl) ? baseUrl : undefined);
  const path = decodeURIComponent(pathname).replace(/^\/+(?:\.\/)?/, "");
  return protocol === "file:" || protocol.startsWith("http") ? path : path.replace(/^(?:[^/]+\/)?\.\//, "");
}

export class SourceLocator {
  private maps = new Map<string, Promise<SourceMap | undefined>>();

  constructor(private target: PageTarget, private documents: ReadonlySet<string>) {}

  forget(): void {
    this.maps.clear();
  }

  async locate({ url, line, column }: CodeFrame): Promise<string> {
    const original = await this.findOriginal(url, line, column).catch(() => undefined);
    return original ?? `${URL.canParse(url) ? toPath(url, url) || "/" : url}:${line}`;
  }

  private async findOriginal(url: string, line: number, column: number): Promise<string | undefined> {
    const map = await this.loadMap(url);
    const entry = map?.findEntry(line - 1, column - 1);
    if (!entry || !("originalSource" in entry)) return undefined;
    return `${toPath(entry.originalSource, url)}:${entry.originalLine + 1}`;
  }

  private loadMap(url: string): Promise<SourceMap | undefined> {
    const known = this.maps.get(url);
    if (known) return known;
    const loading = this.readMap(url).catch(() => undefined);
    this.maps.set(url, loading);
    return loading;
  }

  private async readMap(url: string): Promise<SourceMap | undefined> {
    if (!/^https?:/.test(url) || this.documents.has(url.split("#")[0])) return undefined;
    const script = await this.read(url);
    const reference = [...script.matchAll(/\/\/[#@]\s*sourceMappingURL=(\S+)/g)].at(-1)?.[1];
    if (!reference) return undefined;
    if (DATA_URL.test(reference)) {
      const content = reference.replace(DATA_URL, "");
      return new SourceMap(JSON.parse(reference.includes(";base64,") ? Buffer.from(content, "base64").toString("utf8") : decodeURIComponent(content)));
    }
    const address = new URL(reference, url);
    if (address.origin !== new URL(url).origin) return undefined;
    return new SourceMap(JSON.parse(await this.read(address.href)));
  }

  private async read(url: string): Promise<string> {
    const { resource } = await this.target.send("Network.loadNetworkResource", {
      frameId: this.target.mainFrameId,
      url,
      options: { disableCache: false, includeCredentials: true },
    });
    if (!resource.success) throw new Error(`Cannot read ${url}`);
    const chunks: Buffer[] = [];
    let length = 0;
    try {
      for (let isComplete = false; !isComplete && length < MAX_RESOURCE_LENGTH;) {
        const { data, base64Encoded, eof } = await this.target.send("IO.read", { handle: resource.stream });
        chunks.push(Buffer.from(data, base64Encoded ? "base64" : "utf8"));
        length += data.length;
        isComplete = eof;
      }
    } finally {
      await this.target.send("IO.close", { handle: resource.stream }).catch(() => {});
    }
    return Buffer.concat(chunks).toString("utf8");
  }
}
