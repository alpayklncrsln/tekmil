import type { PageTarget } from "./page-target.js";

const MAX_MESSAGES = 500;
const UNSUPPORTED = "Firefox does not show live messages; wait for the text they put on the page, or use Chrome, Edge or Brave";

export class LiveMessages {
  private received: string[] = [];

  constructor(private target: PageTarget) {
    target.on("Network.webSocketFrameReceived", ({ response }) => this.add(response.payloadData));
    target.on("Network.eventSourceMessageReceived", ({ data }) => this.add(data));
  }

  async requireSupport(): Promise<void> {
    const { userAgent } = await this.target.send("Browser.getVersion");
    if (userAgent.includes("Firefox/")) throw new Error(UNSUPPORTED);
  }

  includes(text: string): boolean {
    return this.received.some((message) => message.includes(text));
  }

  clear(): void {
    this.received = [];
  }

  private add(message: string): void {
    this.received.push(message);
    if (this.received.length > MAX_MESSAGES) this.received.shift();
  }
}
