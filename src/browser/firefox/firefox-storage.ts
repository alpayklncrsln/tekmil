import type { BidiConnection } from "./bidi-connection.js";
import type { FirefoxScripts } from "./firefox-scripts.js";
import type { Commands, FirefoxTabs } from "./firefox-tabs.js";

type BidiCookie = { name: string; value: { type: string; value: string }; domain: string; path: string; httpOnly: boolean; secure: boolean; sameSite: string; expiry?: number };
type Cookie = { name: string; value: string; domain: string; path: string; httpOnly?: boolean; secure?: boolean; sameSite?: string; expires?: number };

const SAME_SITE = ["Strict", "Lax", "None"];
const CLEAR_ORIGIN = `(async () => {
  localStorage.clear();
  for (const { name } of await indexedDB.databases()) indexedDB.deleteDatabase(name);
})()`;

const toCookie = ({ name, value, domain, path, httpOnly, secure, sameSite, expiry }: BidiCookie): Cookie => {
  const strictness = SAME_SITE.find((option) => option.toLowerCase() === sameSite);
  return { name, value: value.type === "base64" ? Buffer.from(value.value, "base64").toString() : value.value, domain, path, httpOnly, secure, ...(strictness && { sameSite: strictness }), expires: expiry ?? -1 };
};

const toBidiCookie = ({ name, value, domain, path, httpOnly, secure, sameSite, expires = -1 }: Cookie): object => ({
  name,
  value: { type: "string", value },
  domain,
  path,
  httpOnly,
  secure,
  ...(sameSite && { sameSite: sameSite.toLowerCase() }),
  ...(expires > 0 && { expiry: Math.floor(expires) }),
});

function reaches({ domain, path, secure }: Cookie, { hostname, pathname, protocol }: URL): boolean {
  const isHost = domain.startsWith(".") ? hostname === domain.slice(1) || hostname.endsWith(domain) : hostname === domain;
  const isPath = pathname === path || pathname.startsWith(path.endsWith("/") ? path : `${path}/`);
  return isHost && isPath && (!secure || protocol === "https:" || hostname === "localhost" || hostname === "127.0.0.1");
}

export class FirefoxStorage {
  constructor(private connection: BidiConnection, private tabs: FirefoxTabs, private scripts: FirefoxScripts) {}

  readonly commands: Commands = {
    "Network.getCookies": async ({ urls }, context) => {
      const cookies = await this.readCookies(this.tabs.userContextOf(context));
      return { cookies: cookies.filter((cookie) => urls.some((url: string) => reaches(cookie, new URL(url)))) };
    },
    "Storage.getCookies": async ({ browserContextId }) => ({ cookies: await this.readCookies(browserContextId) }),
    "Storage.setCookies": async ({ cookies, browserContextId }) => {
      await Promise.all(cookies.map((cookie: Cookie) => this.connection.send("storage.setCookie", { cookie: toBidiCookie(cookie), partition: this.partition(browserContextId) })));
    },
    "Storage.clearCookies": ({ browserContextId }) => this.connection.send("storage.deleteCookies", { partition: this.partition(browserContextId) }),
    "Storage.clearDataForOrigin": (_, context) => this.scripts.read(context, CLEAR_ORIGIN),
  };

  private partition(userContext: string): object {
    return { type: "storageKey", userContext };
  }

  private async readCookies(userContext: string): Promise<Cookie[]> {
    return (await this.connection.send("storage.getCookies", { partition: this.partition(userContext) })).cookies.map(toCookie);
  }
}
