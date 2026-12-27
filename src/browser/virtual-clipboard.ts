import type { PageTarget } from "./page-target.js";

const BINDING = "tekmilClipboardChanged";

function installClipboard(initial: string, binding: string): void {
  let content = initial;
  const notify = (globalThis as any)[binding] as (text: string) => void;
  delete (globalThis as any)[binding];
  const write = (text: string) => {
    content = text;
    notify(text);
  };
  const clipboard = Object.assign(new EventTarget(), {
    readText: async () => content,
    writeText: async (text: string) => write(String(text)),
    read: async () => [new ClipboardItem({ "text/plain": new Blob([content], { type: "text/plain" }) })],
    write: async (items: ClipboardItem[]) => {
      const item = items.find(({ types }) => types.includes("text/plain"));
      if (item) write(await (await item.getType("text/plain")).text());
    },
  });
  if (isSecureContext) Object.defineProperty(Navigator.prototype, "clipboard", { configurable: true, get: () => clipboard });
  const execute = Document.prototype.execCommand;
  Document.prototype.execCommand = function (command: string, ...rest: any[]): boolean {
    if (!["copy", "cut"].includes(command.toLowerCase())) return execute.call(this, command, ...rest);
    const field = this.activeElement;
    const isField = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;
    const selected = isField ? field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0) : String(getSelection());
    const event = new ClipboardEvent(command.toLowerCase(), { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
    const isHandled = !(field ?? this).dispatchEvent(event);
    write(isHandled ? event.clipboardData!.getData("text/plain") : selected);
    if (command.toLowerCase() === "cut" && !isHandled) execute.call(this, "delete");
    return true;
  };
}

export class VirtualClipboard {
  private script?: string;
  private content?: string;

  constructor(private target: PageTarget) {
    target.on("Runtime.bindingCalled", ({ name, payload }) => {
      if (name === BINDING && this.content !== undefined) void this.set(payload).catch(() => {});
    });
  }

  get text(): string | undefined {
    return this.content;
  }

  async set(text: string): Promise<void> {
    const isFirst = this.content === undefined;
    this.content = text;
    if (isFirst) await this.target.send("Runtime.addBinding", { name: BINDING });
    const { identifier } = await this.target.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(${installClipboard})(${JSON.stringify(text)}, ${JSON.stringify(BINDING)})`,
    });
    const previous = this.script;
    this.script = identifier;
    await this.removeScript(previous);
  }

  async reset(): Promise<void> {
    if (this.content === undefined) return;
    this.content = undefined;
    const previous = this.script;
    this.script = undefined;
    await this.removeScript(previous);
    await this.target.send("Runtime.removeBinding", { name: BINDING });
  }

  private async removeScript(identifier?: string): Promise<void> {
    if (identifier !== undefined) await this.target.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }
}
