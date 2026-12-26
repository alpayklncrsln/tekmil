import type { CdpClient } from "./cdp-client.js";

export class PageTarget {
  private subscriptions: (() => void)[] = [];

  private constructor(
    private client: CdpClient,
    private contextId: string,
    private targetId: string,
    private sessionId: string,
    readonly mainFrameId: string,
  ) {}

  static async create(client: CdpClient): Promise<PageTarget> {
    const { browserContextId } = await client.send("Target.createBrowserContext");
    const { targetId } = await client.send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
    const { frameTree } = await client.send("Page.getFrameTree", {}, sessionId);
    return new PageTarget(client, browserContextId, targetId, sessionId, frameTree.frame.id);
  }

  send(method: string, params: object = {}, timeoutMs?: number): Promise<any> {
    return this.client.send(method, params, this.sessionId, timeoutMs);
  }

  on(event: string, listener: (params: any) => void): void {
    this.subscriptions.push(this.client.on(event, (params, sessionId) => {
      if (sessionId === this.sessionId) listener(params);
    }));
  }

  onNewTab(listener: () => void): void {
    this.subscriptions.push(this.client.on("Target.targetCreated", ({ targetInfo }) => {
      const { type, browserContextId, targetId } = targetInfo;
      if (type === "page" && browserContextId === this.contextId && targetId !== this.targetId) listener();
    }));
  }

  async dispose(): Promise<void> {
    this.subscriptions.forEach((unsubscribe) => unsubscribe());
    await this.client.send("Target.disposeBrowserContext", { browserContextId: this.contextId }).catch(() => {});
  }
}
