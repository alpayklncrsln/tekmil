export type ConnectAddress = { host: string; path?: string };

export const AUTOMATIC = "auto";

export const EXTENSION = "extension";

export const BROWSER_PATH = "/devtools/browser";

const LOOPBACK = /^(?:127\.\d+\.\d+\.\d+|\[::1\])$/;

export function parseConnectAddress(text: string): ConnectAddress | undefined {
  const address = text.includes("://") ? text : `http://${text}`;
  if (!URL.canParse(address)) return undefined;
  const { protocol, hostname, port, pathname, search, hash, username, password } = new URL(address);
  const name = hostname === "localhost" ? "127.0.0.1" : hostname;
  if (!LOOPBACK.test(name) || !port || search || hash || username || password) return undefined;
  const host = `${name}:${port}`;
  if (protocol === "http:" && pathname === "/") return { host };
  if (protocol === "ws:" && pathname.startsWith(`${BROWSER_PATH}/`)) return { host, path: pathname };
  return undefined;
}
