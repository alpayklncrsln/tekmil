import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import * as z from "zod";
import { EXTENSION_ORIGIN } from "../browser/extension-link.js";
import { acceptSocket } from "../shared/socket-server.js";
import type { DetailKind } from "../tasks/job-history.js";
import type { JobDesk, JobOrder, JobRequest } from "./job-desk.js";

export const HUB_PORT = Number(process.env.TEKMIL_EXTENSION_PORT) || 47_653;

const HOST = "127.0.0.1";
const MAX_BODY_LENGTH = 100_000;
const ORDER_LIFE_MS = 15_000;
const RETRY_MS = 30_000;

const requestSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("record"), name: z.string() }),
  z.strictObject({ kind: z.literal("run"), name: z.string(), inputs: z.record(z.string(), z.string()), proof: z.strictObject({ pictures: z.boolean().optional(), video: z.boolean().optional() }).optional() }),
  z.strictObject({ kind: z.literal("collect"), title: z.string(), table: z.int().min(1) }),
  z.strictObject({ kind: z.literal("track"), title: z.string(), url: z.string(), selector: z.string().min(1) }),
]);
const exportSchema = z.strictObject({ name: z.string(), format: z.enum(["playwright", "guide"]) });
const failureSchema = z.strictObject({ kind: z.enum(["collect", "track"]), reason: z.string() });
const detailSchema = z.uuid();
const daysSchema = z.int().min(0).max(3_650);
const DETAIL_PATH = /^\/details\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(html|webm)$/;
const BYTE_RANGE = /^bytes=(\d+)-(\d*)$/;
const DETAIL_TYPES = { html: "text/html; charset=utf-8", webm: "video/webm" };
const commandSchema = z.enum(["finish", "cancel", "approve", "refuse", "dismiss"]);

async function readJson(request: IncomingMessage): Promise<unknown> {
  let body = "";
  for await (const part of request) {
    body += part;
    if (body.length > MAX_BODY_LENGTH) throw new Error("Request is too large");
  }
  return JSON.parse(body || "null");
}

export class ExtensionHub {
  private detailKeys = new Map<string, string>();
  private orders = new Map<string, JobOrder>();
  private server: Server;
  private retry?: NodeJS.Timeout;
  usedAt = Date.now();

  constructor(private desk: JobDesk, private port = HUB_PORT) {
    this.server = createServer((request, response) => {
      this.respond(request, response).catch((error: Error) => response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ problem: error.message })));
    });
    this.server.on("upgrade", (request: IncomingMessage, stream: Duplex, head: Buffer) => this.connect(request, stream, head));
  }

  listen(): Promise<boolean> {
    return new Promise((resolve) => {
      this.server.once("error", () => resolve(false));
      this.server.listen(this.port, HOST, () => {
        this.port = (this.server.address() as AddressInfo).port;
        resolve(true);
      });
    });
  }

  async keepListening(): Promise<void> {
    if (await this.listen()) return void this.server.unref();
    this.retry = setTimeout(() => void this.keepListening(), RETRY_MS).unref();
  }

  close(): void {
    clearTimeout(this.retry);
    this.server.close();
    this.server.closeAllConnections();
  }

  get address(): string {
    return `${HOST}:${this.port}`;
  }

  private isFromExtension({ headers }: IncomingMessage): boolean {
    return headers.origin === EXTENSION_ORIGIN && headers.host === this.address;
  }

  private async respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method === "GET" && request.headers.host === this.address) return this.showDetails(request, response);
    if (request.method !== "POST" || !this.isFromExtension(request)) return void response.writeHead(403).end();
    this.usedAt = Date.now();
    const sendJson = (value: unknown) => response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(value));
    const input = await readJson(request);
    switch (request.url) {
      case "/state": return void sendJson(await this.desk.describe());
      case "/order": return void sendJson({ ticket: await this.accept(requestSchema.parse(input)) });
      case "/sites": return void sendJson(await this.desk.countBySite());
      case "/export": {
        const { name, format } = exportSchema.parse(input);
        return void sendJson(await this.desk.export(name, format));
      }
      case "/details": {
        const id = detailSchema.parse(input);
        const key = randomUUID();
        this.detailKeys.set(key, id);
        return void sendJson({ path: `details/${key}/${id}.html` });
      }
      case "/history":
        await this.desk.keepHistoryFor(daysSchema.parse(input));
        return void sendJson({});
      case "/failure": {
        const { kind, reason } = failureSchema.parse(input);
        this.desk.fail(kind, reason);
        return void sendJson({});
      }
      case "/command":
        this.desk.command(commandSchema.parse(input));
        return void sendJson({});
      default: response.writeHead(404).end();
    }
  }

  private async showDetails({ url = "", headers }: IncomingMessage, response: ServerResponse): Promise<void> {
    const [, key = "", id = "", kind] = DETAIL_PATH.exec(url) ?? [];
    const content = this.detailKeys.get(key) === id ? await this.desk.readDetails(id, kind as DetailKind) : undefined;
    if (!content) return void response.writeHead(404).end();
    const range = BYTE_RANGE.exec(headers.range ?? "");
    const start = Number(range?.[1] ?? 0);
    const end = Math.min(Number(range?.[2] || content.length - 1), content.length - 1);
    if (start > end) return void response.writeHead(416, { "content-range": `bytes */${content.length}` }).end();
    response.writeHead(range ? 206 : 200, {
      "content-type": DETAIL_TYPES[kind as DetailKind],
      "content-length": end - start + 1,
      "accept-ranges": "bytes",
      ...(range && { "content-range": `bytes ${start}-${end}/${content.length}` }),
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    }).end(content.subarray(start, end + 1));
  }

  private async accept(request: JobRequest): Promise<string> {
    const order = await this.desk.prepare(request);
    const ticket = randomUUID();
    this.orders.set(ticket, order);
    setTimeout(() => this.orders.delete(ticket), ORDER_LIFE_MS).unref();
    return ticket;
  }

  private connect(request: IncomingMessage, stream: Duplex, head: Buffer): void {
    const ticket = request.url!.slice(1);
    const order = this.orders.get(ticket);
    if (!order || !this.isFromExtension(request)) return void stream.destroy();
    this.orders.delete(ticket);
    void this.desk.perform(order, acceptSocket(request, stream, head));
  }
}
