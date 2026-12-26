import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { BrowserOptions, BrowserSelection } from "../browser/browser-choice.js";
import { browserSelectionSchema } from "../config/settings.js";
import type { RunRegistry } from "../timeline/run-registry.js";
import type { TimelineTool } from "./timeline-tools.js";

const HOST = "127.0.0.1";
const MAX_BODY_LENGTH = 1_000_000;

export type BrowserMenu = { describe(): Promise<BrowserOptions>; select(name: BrowserSelection): Promise<void> };

export type WatchPages = { watch: string; timeline: string };

async function readJson(request: IncomingMessage): Promise<any> {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > MAX_BODY_LENGTH) throw new Error("Request is too large");
  }
  return JSON.parse(body);
}

export class WatchServer {
  private address?: Promise<string>;
  private root = `/${randomBytes(16).toString("hex")}/`;

  constructor(private pages: WatchPages, private runs: RunRegistry, private tools: TimelineTool[], private menu: BrowserMenu) {}

  start(): Promise<string> {
    this.address ??= this.listen();
    return this.address;
  }

  private listen(): Promise<string> {
    const server = createServer((request, response) => {
      this.respond(request, response).catch((error: Error) => response.writeHead(400).end(error.message));
    });
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, HOST, () => {
        server.unref();
        resolve(`http://${HOST}:${(server.address() as AddressInfo).port}${this.root}`);
      });
    });
  }

  private async respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const sendHtml = (page: string) => response.writeHead(200, { "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer" }).end(page);
    const sendJson = (value: unknown) => response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(value));
    if (!request.url?.startsWith(this.root)) {
      response.writeHead(404).end();
      return;
    }
    switch (`${request.method} ${request.url.slice(this.root.length).split("?")[0]}`) {
      case "GET ": return void sendHtml(this.pages.watch);
      case "GET timeline": return void sendHtml(this.pages.timeline);
      case "GET run": return void sendJson(this.describeRun());
      case "GET browser": return void sendJson(await this.menu.describe());
      case "POST browser":
        await this.menu.select(browserSelectionSchema.parse(await readJson(request)));
        return void sendJson(await this.menu.describe());
      case "POST call": return void sendJson(await this.call(await readJson(request)));
      default: response.writeHead(404).end();
    }
  }

  private describeRun(): object {
    const run = this.runs.latest;
    return run ? { id: run.id, steps: run.steps, result: run.result } : {};
  }

  private call({ name, arguments: input }: { name: string; arguments: unknown }): Promise<object> {
    const tool = this.tools.find((candidate) => candidate.name === name);
    if (!tool) throw new Error("Unknown tool");
    return tool.handle(input);
  }
}
