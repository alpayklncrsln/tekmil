import type { PageTarget } from "./page-target.js";

const MAX_MESSAGES = 500;

export class LiveMessages {
  private received: string[] = [];

  constructor(target: PageTarget) {
    target.on("Network.webSocketFrameReceived", ({ response }) => this.add(response.payloadData));
    target.on("Network.eventSourceMessageReceived", ({ data }) => this.add(data));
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
