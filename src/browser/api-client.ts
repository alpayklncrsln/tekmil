import type { PageTarget } from "./page-target.js";

export type ApiRequest = { url: string; method?: string; headers?: Record<string, string>; body?: string; timeoutMs: number };
export type ApiResponse = { status: number; body: string; durationMs: number; retryAfterMs?: number };
type AddressCheck = (url: string) => void;

const MAX_REDIRECTS = 10;
const REDIRECTS = [301, 302, 303, 307, 308];
const PRIVATE_HEADERS = /^(?:authorization|cookie|proxy-authorization)$/i;

async function readCookies(target: PageTarget, url: string): Promise<Record<string, string>> {
  const { cookies } = await target.send("Network.getCookies", { urls: [url] });
  const cookie = cookies.map(({ name, value }: { name: string; value: string }) => `${name}=${value}`).join("; ");
  return cookie ? { cookie } : {};
}

function redirect({ url, method, headers = {}, body }: Omit<ApiRequest, "timeoutMs">, status: number, location: string): Omit<ApiRequest, "timeoutMs"> {
  const next = new URL(location, url);
  const isSameOrigin = next.origin === new URL(url).origin;
  const kept = isSameOrigin ? headers : Object.fromEntries(Object.entries(headers).filter(([name]) => !PRIVATE_HEADERS.test(name)));
  const keepsBody = status === 307 || status === 308 || ["GET", "HEAD"].includes(method!);
  return { url: next.href, headers: kept, ...(keepsBody ? { method, body } : { method: "GET" }) };
}

async function send(target: PageTarget | undefined, { timeoutMs, ...request }: ApiRequest, check: AddressCheck): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  let current: Omit<ApiRequest, "timeoutMs"> = { ...request, method: request.method ?? (request.body === undefined ? "GET" : "POST") };
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const { url, method, headers, body } = current;
    if (!/^https?:\/\//i.test(url)) throw new Error("Only http and https addresses can be requested");
    check(url);
    const isJson = body !== undefined && /^\s*[[{]/.test(body);
    const response = await fetch(url, { method, body, signal, redirect: "manual", headers: { ...(target && await readCookies(target, url)), ...(isJson && { "content-type": "application/json" }), ...headers } });
    const location = response.headers.get("location");
    if (!REDIRECTS.includes(response.status) || !location) return response;
    await response.body?.cancel();
    current = redirect(current, response.status, location);
  }
  throw new Error(`${request.url.split("?")[0]} redirects too many times`);
}

export async function sendApiRequest(target: PageTarget, request: ApiRequest, check: AddressCheck): Promise<ApiResponse> {
  const startedAt = performance.now();
  const response = await send(target, request, check);
  const retryAfter = Number(response.headers.get("retry-after") ?? NaN);
  return {
    status: response.status,
    body: await response.text(),
    durationMs: Math.round(performance.now() - startedAt),
    ...(retryAfter >= 0 && { retryAfterMs: retryAfter * 1_000 }),
  };
}

export async function fetchFile(target: PageTarget, url: string, timeoutMs: number, check: AddressCheck): Promise<Buffer> {
  const response = await send(target, { url, timeoutMs }, check);
  if (!response.ok) throw new Error(`${url.split("?")[0]} returned ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function visitLink(url: string, isPage: boolean, timeoutMs: number, check: AddressCheck): Promise<{ status: number; body?: string }> {
  let response = await send(undefined, { url, method: isPage ? "GET" : "HEAD", timeoutMs }, check);
  if (!isPage && response.status >= 400) {
    await response.body?.cancel();
    response = await send(undefined, { url, timeoutMs }, check);
  }
  if (isPage && response.ok && /html/i.test(response.headers.get("content-type") ?? "")) return { status: response.status, body: await response.text() };
  await response.body?.cancel();
  return { status: response.status };
}
