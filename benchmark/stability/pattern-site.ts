import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { sleep } from "../../src/shared/time.js";
import { districts, PAGES, products, productsOf } from "./pattern-pages.js";

export type Chaos = { latestMs?: number; dropped?: number; empty?: number; busy?: number; lostAnswers?: number };
export type Submission = { run: string; body: string };

const PAGE_COUNT = 3;
const DISTANCE = 384;
const CUT_AFTER_MS = 30;
const PHONE = /^5\d{9}$/;

function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

export const codeOf = (body: string) => [...body].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 900_000, 7) + 100_000;

async function readBody(request: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body;
}

export class PatternSite {
  chaos: Chaos = {};
  submissions: Submission[] = [];
  private random = createRandom(1);
  private server: Server = createServer((request, response) => void this.answer(request, response));

  async open(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
  }

  get address(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  close(): void {
    this.server.close();
    this.server.closeAllConnections();
  }

  begin(chaos: Chaos, seed: number): void {
    this.chaos = chaos;
    this.random = createRandom(seed);
  }

  private happens = (share = 0) => this.random() < share;

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url!, this.address);
    if (url.pathname === "/favicon.ico") return void response.writeHead(204).end();
    const { latestMs = 0, dropped, empty, busy, lostAnswers } = this.chaos;
    await sleep(this.random() * latestMs);
    if (request.method === "POST") {
      const body = await readBody(request);
      const answer = this.accept(url.searchParams.get("run") ?? "", url.pathname, body);
      return this.happens(lostAnswers) ? this.cutShort(response) : this.send(response, answer);
    }
    if (this.happens(dropped)) return void request.socket.destroy();
    if (this.happens(busy)) return void response.writeHead(429, { "content-type": "text/html; charset=utf-8" }).end("Çok sık istek gönderildi.");
    if (this.happens(empty)) return void response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end();
    const html = PAGES[url.pathname];
    if (html) return void response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(html);
    this.send(response, this.lookUp(url));
  }

  private send(response: ServerResponse, content: object | undefined): void {
    response.writeHead(content ? 200 : 404, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(content ?? {}));
  }

  private cutShort(response: ServerResponse): void {
    response.writeHead(200, { "content-type": "application/json; charset=utf-8" }).write("{");
    setTimeout(() => response.destroy(), CUT_AFTER_MS);
  }

  private accept(run: string, path: string, body: string): object {
    if (path === "/api/apply" && !PHONE.test((JSON.parse(body) as { phone: string }).phone)) return { problem: "Telefon 5 ile başlamalı ve 10 hane olmalı." };
    this.submissions.push({ run, body });
    return { code: codeOf(body) };
  }

  private lookUp({ pathname, searchParams }: URL): object | undefined {
    const search = searchParams.get("search");
    if (pathname === "/api/distance") return { kilometres: DISTANCE };
    if (pathname === "/api/districts") return { items: districts[searchParams.get("city") ?? ""] ?? [] };
    if (pathname !== "/api/products") return undefined;
    if (search !== null) return { items: products.filter(({ name }) => name.includes(search)) };
    return { items: productsOf(Number(searchParams.get("page"))), pages: PAGE_COUNT };
  }
}
