import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { BrowserOptions } from "../browser/browser-choice.js";
import type { Run, RunRegistry } from "../timeline/run-registry.js";
import { describeTabs } from "../timeline/run-tab.js";
import type { Language } from "../timeline/step-label.js";
import type { TimelineTool } from "./timeline-tools.js";

const HOST = "127.0.0.1";
const MAX_BODY_LENGTH = 1_000_000;
const CLOSED_AFTER_MS = 90_000;

export type BrowserMenu = { describe(): Promise<BrowserOptions>; select(name: string): Promise<void>; canShow(session?: string): boolean; show(session?: string): Promise<void> };

export type PictureSwitch = { describe(): boolean | undefined; select(isWanted: boolean): void };

export type WatchOptions = { language: Language; noteViewer(): void };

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
  private seenAt?: number;
  private root = `/${randomBytes(16).toString("hex")}/`;

  constructor(private pages: WatchPages, private runs: RunRegistry, private tools: TimelineTool[], private menu: BrowserMenu, private pictures: PictureSwitch, private options: WatchOptions) {}

  get isOpen(): boolean {
    return this.seenAt !== undefined && Date.now() - this.seenAt < CLOSED_AFTER_MS;
  }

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
    const wanted = this.findRun(request.url);
    switch (`${request.method} ${request.url.slice(this.root.length).split("?")[0]}`) {
      case "GET ": return void sendHtml(this.pages.watch);
      case "GET timeline": return void sendHtml(this.pages.timeline);
      case "GET run":
        this.seenAt = Date.now();
        this.options.noteViewer();
        return void sendJson(this.describeRun(wanted));
      case "GET browser": return void sendJson(await this.menu.describe());
      case "POST browser":
        await this.menu.select(String(await readJson(request)));
        return void sendJson(await this.menu.describe());
      case "POST show": return void sendJson((await this.menu.show(wanted?.session)) ?? {});
      case "POST pictures":
        this.pictures.select((await readJson(request)) === true);
        return void sendJson({});
      case "POST call": return void sendJson(await this.call(await readJson(request)));
      default: response.writeHead(404).end();
    }
  }

  private findRun(url: string): Run | undefined {
    const id = Number(new URL(url, `http://${HOST}`).searchParams.get("run"));
    return this.runs.get(id) ?? this.runs.latest;
  }

  private describeRun(run?: Run): object {
    const pictures = this.pictures.describe();
    return run ? { id: run.id, steps: run.steps, result: run.result, canShow: this.menu.canShow(run.session), pictures, isPast: run !== this.runs.latest && Boolean(run.result), tabs: describeTabs(this.runs.runs, this.options.language) } : { pictures };
  }

  private call({ name, arguments: input }: { name: string; arguments: unknown }): Promise<object> {
    const tool = this.tools.find((candidate) => candidate.name === name);
    if (!tool) throw new Error("Unknown tool");
    return tool.handle(input);
  }
}
