type Address = { protocol: string; host: string; hostname: string; port: string; origin: string; pathname: string; search: string; hash: string; href: string; searchParams: object };

export function installScriptHelpers(): void {
  String.prototype.matchAll = function (pattern: RegExp | string) {
    const expression = typeof pattern === "string" ? new RegExp(pattern, "g") : new RegExp(pattern);
    const matches: RegExpExecArray[] = [];
    const text = String(this);
    for (let match = expression.exec(text); match; match = expression.exec(text)) {
      matches.push(match);
      if (match[0] === "") expression.lastIndex++;
    }
    return matches as unknown as ReturnType<string["matchAll"]>;
  };

  Object.fromEntries = (entries: Iterable<readonly unknown[]>) => {
    const result: Record<string, unknown> = {};
    for (const [key, value] of entries) result[String(key)] = value;
    return result;
  };

  const decode = (text: string) => decodeURIComponent(text.replace(/\+/g, " "));

  class ReadOnlySearchParams {
    private pairs: [string, string][];

    constructor(search: string) {
      this.pairs = search.replace(/^\?/, "").split("&").filter(Boolean).map((pair) => {
        const [key, ...rest] = pair.split("=");
        return [decode(key), decode(rest.join("="))];
      });
    }

    get(name: string): string | null {
      return this.pairs.find(([key]) => key === name)?.[1] ?? null;
    }

    getAll(name: string): string[] {
      return this.pairs.filter(([key]) => key === name).map(([, value]) => value);
    }

    has(name: string): boolean {
      return this.pairs.some(([key]) => key === name);
    }

    [Symbol.iterator]() {
      return this.pairs[Symbol.iterator]();
    }
  }

  class ReadOnlyAddress implements Address {
    protocol: string;
    host: string;
    hostname: string;
    port: string;
    origin: string;
    pathname: string;
    search: string;
    hash: string;
    href: string;
    searchParams: ReadOnlySearchParams;

    constructor(address: string, base?: string) {
      const text = String(address);
      const origin = base === undefined ? "" : /^[a-z][\w+.-]*:\/\/[^/?#]*/i.exec(String(base))?.[0] ?? "";
      const parts = /^([a-z][\w+.-]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(/^\/(?!\/)/.test(text) ? origin + text : text);
      if (!parts) throw new TypeError(`Invalid URL: ${text}`);
      const [, protocol, host, pathname, search = "", hash = ""] = parts;
      this.protocol = protocol.toLowerCase();
      this.host = host.toLowerCase();
      this.hostname = this.host.replace(/:\d+$/, "");
      this.port = /:(\d+)$/.exec(host)?.[1] ?? "";
      this.origin = `${this.protocol}//${this.host}`;
      this.pathname = pathname || "/";
      this.search = search === "?" ? "" : search;
      this.hash = hash === "#" ? "" : hash;
      this.href = this.origin + this.pathname + this.search + this.hash;
      this.searchParams = new ReadOnlySearchParams(this.search);
    }

    toString(): string {
      return this.href;
    }
  }

  Object.assign(globalThis, { URL: ReadOnlyAddress, URLSearchParams: ReadOnlySearchParams });
}
