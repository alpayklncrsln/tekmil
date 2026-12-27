import { createServer, type Server } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { Browser } from "../../src/browser/browser.js";
import { CdpClient } from "../../src/browser/cdp-client.js";
import { settingsSchema } from "../../src/config/settings.js";
import { poll } from "../../src/shared/time.js";

export type Approval = "allow" | "reject" | "ignore";

type Tab = { targetId: string; url: string };

export class UserBrowser {
  approval: Approval = "allow";
  readonly requestedPaths: string[] = [];
  private sockets = new Set<Socket>();
  private browser!: Browser;
  private client!: CdpClient;
  private url!: URL;

  private constructor(private server: Server) {}

  static async start(): Promise<UserBrowser> {
    const server = createServer((_, response) => response.writeHead(404).end());
    const user = new UserBrowser(server);
    server.on("upgrade", (request, socket: Socket) => user.answer(request.url!, request.rawHeaders, socket));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    await user.launch();
    return user;
  }

  get approvalAddress(): string {
    return `127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  get portAddress(): string {
    return `http://${this.url.host}`;
  }

  get socketAddress(): string {
    return this.url.href;
  }

  async launch(): Promise<void> {
    this.browser = await Browser.launch(settingsSchema.parse({}));
    this.url = new URL((this.browser as unknown as { client: { socket: WebSocket } }).client.socket.url);
    this.client = await CdpClient.connect(this.url.href);
  }

  async openTab(url: string): Promise<string> {
    const { targetId } = await this.client.send("Target.createTarget", { url });
    await poll(() => this.evaluate(targetId, "document.readyState + location.href"), { until: (state) => state === `complete${url}`, timeoutMs: 10_000, intervalMs: 50 });
    return targetId;
  }

  async listTabs(): Promise<Tab[]> {
    const { targetInfos } = await this.client.send("Target.getTargets");
    return targetInfos.filter(({ type }: { type: string }) => type === "page");
  }

  async waitForTabs(count: number): Promise<Tab[]> {
    return poll(() => this.listTabs(), { until: (tabs) => tabs.length === count, timeoutMs: 5_000, intervalMs: 50 });
  }

  async evaluate(targetId: string, expression: string): Promise<any> {
    const { sessionId } = await this.client.send("Target.attachToTarget", { targetId, flatten: true });
    const { result } = await this.client.send("Runtime.evaluate", { expression, returnByValue: true, userGesture: true }, sessionId);
    await this.client.send("Target.detachFromTarget", { sessionId });
    return result.value;
  }

  async input(targetId: string, events: { method: string; params: object }[]): Promise<void> {
    const { sessionId } = await this.client.send("Target.attachToTarget", { targetId, flatten: true });
    for (const { method, params } of events) await this.client.send(`Input.${method}`, params, sessionId);
    await this.client.send("Target.detachFromTarget", { sessionId });
  }

  async closeTab(targetId: string): Promise<void> {
    await this.client.send("Target.closeTarget", { targetId });
    await poll(() => this.listTabs(), { until: (tabs) => tabs.every((tab) => tab.targetId !== targetId), timeoutMs: 5_000, intervalMs: 50 });
  }

  async quit(): Promise<void> {
    this.client.close();
    await this.browser.close();
  }

  async dispose(): Promise<void> {
    await this.quit();
    this.sockets.forEach((socket) => socket.destroy());
    this.server.close();
  }

  private answer(path: string, headers: string[], socket: Socket): void {
    this.requestedPaths.push(path);
    this.sockets.add(socket);
    socket.on("error", () => {});
    if (this.approval === "ignore") return;
    if (this.approval === "reject") return void socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    const upstream = connect(Number(this.url.port), this.url.hostname, () => {
      const lines = headers.flatMap((name, index) => (index % 2 ? [] : [`${name}: ${headers[index + 1]}`]));
      upstream.write(`GET ${this.url.pathname} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`);
      upstream.pipe(socket).pipe(upstream);
    });
    upstream.on("error", () => socket.destroy());
    upstream.on("close", () => socket.destroy());
  }
}
