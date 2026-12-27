import { maskSecrets } from "../shared/mask.js";
import { describeConsoleCall } from "./error-monitor.js";
import type { PageTarget } from "./page-target.js";

type Exchange = { requestId: string; method: string; url: string; type: string; status?: number };

const DATA_TYPES = ["Document", "Fetch", "XHR", "EventSource", "WebSocket"];
const MAX_KEPT = 1_000;
const MAX_TEXT = 300;

export class PageLog {
  private exchanges: Exchange[] = [];
  private lines: string[] = [];

  constructor(private target: PageTarget) {
    target.on("Network.requestWillBeSent", ({ requestId, request, type }) => {
      this.keep(this.exchanges, { requestId, method: request.method, url: request.url, type });
    });
    target.on("Network.responseReceived", ({ requestId, response }) => {
      const exchange = this.find(requestId);
      if (exchange) exchange.status = response.status;
    });
    target.onAnywhere("Runtime.consoleAPICalled", ({ type, args }) => {
      this.keep(this.lines, maskSecrets(`${type}: ${describeConsoleCall(args)}`).slice(0, MAX_TEXT));
    });
  }

  clear(): void {
    this.exchanges = [];
    this.lines = [];
  }

  messages(contains = ""): string[] {
    return this.lines.filter((line) => line.includes(contains));
  }

  traffic(contains?: string): string[] {
    return this.select(contains).map(({ method, url, type, status }) => `${method} ${maskSecrets(url).slice(0, MAX_TEXT)} ${status ?? "no answer"} ${type.toLowerCase()}`);
  }

  async lastBody(contains?: string): Promise<string | undefined> {
    const exchange = this.select(contains).filter(({ status }) => status !== undefined).at(-1);
    if (!exchange) return undefined;
    const { body, base64Encoded } = await this.target.send("Network.getResponseBody", { requestId: exchange.requestId });
    return maskSecrets(base64Encoded ? Buffer.from(body, "base64").toString("utf8") : body);
  }

  private select(contains?: string): Exchange[] {
    return this.exchanges.filter(({ url, type }) => (contains === undefined ? DATA_TYPES.includes(type) : url.includes(contains)));
  }

  private find(requestId: string): Exchange | undefined {
    return this.exchanges.findLast((exchange) => exchange.requestId === requestId);
  }

  private keep<T>(entries: T[], entry: T): void {
    entries.push(entry);
    if (entries.length > MAX_KEPT) entries.shift();
  }
}
