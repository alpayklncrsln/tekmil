import type { PageTarget } from "./page-target.js";

export type FakeSocket = { url: string; messages?: string[]; replies?: Record<string, string> };

function installFakeSockets(fakes: FakeSocket[]): void {
  const RealSocket = globalThis.WebSocket;
  const matches = (pattern: string, url: string) => {
    const parts = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`^${parts.join(".*")}$`).test(url);
  };

  class ScriptedSocket extends EventTarget {
    readyState = 0;
    bufferedAmount = 0;
    extensions = "";
    protocol = "";
    binaryType = "blob";
    onopen: ((event: Event) => void) | null = null;
    onmessage: ((event: Event) => void) | null = null;
    onclose: ((event: Event) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;

    constructor(readonly url: string, private fake: FakeSocket) {
      super();
      setTimeout(() => {
        if (this.readyState !== 0) return;
        this.readyState = 1;
        this.emit(new Event("open"));
        fake.messages?.forEach((message) => this.receive(message));
      });
    }

    send(data: unknown): void {
      if (this.readyState === 0) throw new DOMException("Still in CONNECTING state", "InvalidStateError");
      const reply = Object.entries(this.fake.replies ?? {}).find(([text]) => String(data).includes(text));
      if (reply) this.receive(reply[1]);
    }

    close(code = 1000, reason = ""): void {
      if (this.readyState >= 2) return;
      this.readyState = 2;
      setTimeout(() => {
        this.readyState = 3;
        this.emit(new CloseEvent("close", { code, reason, wasClean: true }));
      });
    }

    private receive(data: string): void {
      setTimeout(() => {
        if (this.readyState === 1) this.emit(new MessageEvent("message", { data, origin: new URL(this.url).origin }));
      });
    }

    private emit(event: Event): void {
      this.dispatchEvent(event);
      (this as any)[`on${event.type}`]?.(event);
    }
  }

  globalThis.WebSocket = new Proxy(RealSocket, {
    construct(target, [address, protocols]) {
      const url = new URL(address, location.href);
      url.protocol = url.protocol.replace("http", "ws");
      const fake = fakes.find((candidate) => matches(candidate.url, url.href));
      return fake ? new ScriptedSocket(url.href, fake) : Reflect.construct(target, protocols === undefined ? [address] : [address, protocols]);
    },
  });
}

export class FakeSockets {
  private fakes: FakeSocket[] = [];
  private script?: string;

  constructor(private target: PageTarget) {}

  async add(fake: FakeSocket): Promise<void> {
    this.fakes = [fake, ...this.fakes.filter(({ url }) => url !== fake.url)];
    await this.install();
  }

  async reset(): Promise<void> {
    if (!this.fakes.length) return;
    this.fakes = [];
    await this.install();
  }

  private async install(): Promise<void> {
    if (this.script !== undefined) await this.target.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.script });
    this.script = undefined;
    if (!this.fakes.length) return;
    const { identifier } = await this.target.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${installFakeSockets})(${JSON.stringify(this.fakes)})` });
    this.script = identifier;
  }
}
