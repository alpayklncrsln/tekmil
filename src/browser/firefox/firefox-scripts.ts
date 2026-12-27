import type { BidiConnection } from "./bidi-connection.js";
import type { Commands, FirefoxTabs } from "./firefox-tabs.js";
import { toPlainValue } from "./remote-values.js";

type Place = { context: string; sandbox?: string };
type Handle = Place & { sharedId: string };
export type PagePoint = { context: string; x: number; y: number };
type Binding = { script: string; sandbox?: string };

const NO_READ_ONLY_MODE = "Firefox cannot run `script` steps: it has no read-only mode, and Tekmil never lets a script change a page. Use `read`, `collect` or another browser";

const encode = (value: object): string => JSON.stringify(value);
const decode = <T>(text: string): T => JSON.parse(text);
const omitEmpty = ({ context, sandbox }: Place): Place => ({ context, ...(sandbox && { sandbox }) });

function findFrameAt(x: number, y: number): object | undefined {
  let element = document.elementFromPoint(x, y);
  while (element?.shadowRoot) {
    const inner: Element | null = element.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === element) break;
    element = inner;
  }
  if (!(element instanceof HTMLIFrameElement) || !element.contentWindow) return undefined;
  const { left, top } = element.getBoundingClientRect();
  const { paddingLeft, paddingTop } = getComputedStyle(element);
  return { frame: element.contentWindow, left: left + element.clientLeft + parseFloat(paddingLeft), top: top + element.clientTop + parseFloat(paddingTop) };
}

function listFrames(): object[] {
  return [...document.querySelectorAll("iframe")].filter((element) => element.contentWindow).map((element) => {
    const { left, top } = element.getBoundingClientRect();
    const { paddingLeft, paddingTop } = getComputedStyle(element);
    return { frame: element.contentWindow, left: left + element.clientLeft + parseFloat(paddingLeft), top: top + element.clientTop + parseFloat(paddingTop) };
  });
}

function installBinding(name: string, send: (text: string) => void): void {
  (globalThis as any)[name] = (text: string) => send(text);
}

export class FirefoxScripts {
  private bindings = new Map<string, Binding>();

  constructor(private connection: BidiConnection, private tabs: FirefoxTabs) {
    connection.on("script.message", ({ channel, data, source }) => {
      tabs.notify(source.context, "Runtime.bindingCalled", { name: channel, payload: String(toPlainValue(data)) });
    });
  }

  readonly commands: Commands = {
    "Runtime.enable": () => ({}),
    "Runtime.evaluate": (params, context) => this.evaluate(params, context),
    "Runtime.callFunctionOn": (params) => this.callOn(params),
    "Runtime.addBinding": ({ name, executionContextName }, context) => this.addBinding(name, context, executionContextName),
    "Runtime.removeBinding": ({ name }, context) => this.removeBinding(name, context),
    "Page.createIsolatedWorld": ({ frameId, worldName }) => ({ executionContextId: encode({ context: frameId, sandbox: worldName }) }),
    "Page.addScriptToEvaluateOnNewDocument": (params, context) => this.addPreload(params, context),
    "Page.removeScriptToEvaluateOnNewDocument": ({ identifier }) => this.connection.send("script.removePreloadScript", { script: identifier }),
    "DOM.describeNode": ({ objectId }) => this.describeFrame(objectId),
    "DOM.setFileInputFiles": ({ files, objectId }) => {
      const { context, sharedId } = decode<Handle>(objectId);
      return this.connection.send("input.setFiles", { context, element: { sharedId }, files });
    },
  };

  async read(context: string, expression: string): Promise<any> {
    const { result } = await this.evaluate({ expression, returnByValue: true, awaitPromise: true }, context);
    return result?.value;
  }

  async findFocusedContext(context: string): Promise<string> {
    const answer = await this.connection.send("script.evaluate", { expression: "document.activeElement?.contentWindow", target: { context }, awaitPromise: false });
    const inner = answer.result?.type === "window" ? answer.result.value.context : undefined;
    return inner ? this.findFocusedContext(inner) : context;
  }

  async findPlace(place: PagePoint): Promise<PagePoint> {
    const inner = await this.enterFrame(place);
    return inner ? this.findPlace(inner) : place;
  }

  async toFramePoint(wanted: string, place: PagePoint): Promise<PagePoint> {
    if (place.context === wanted) return place;
    const { result } = await this.connection.send("script.evaluate", { expression: `(${listFrames})()`, target: { context: place.context }, awaitPromise: false });
    for (const { value } of result.value ?? []) {
      const { frame, left, top } = Object.fromEntries(value);
      const inner = { context: frame.value.context, x: place.x - left.value, y: place.y - top.value };
      const found = await this.toFramePoint(wanted, inner).catch(() => undefined);
      if (found?.context === wanted) return found;
    }
    return place;
  }

  private async enterFrame({ context, x, y }: PagePoint): Promise<PagePoint | undefined> {
    const { result } = await this.connection.send("script.evaluate", { expression: `(${findFrameAt})(${x}, ${y})`, target: { context }, awaitPromise: false });
    if (result?.type !== "object") return undefined;
    const { frame, left, top } = Object.fromEntries(result.value);
    return { context: frame.value.context, x: x - left.value, y: y - top.value };
  }

  private async evaluate({ expression, contextId, returnByValue = false, awaitPromise = false, throwOnSideEffect }: any, context: string): Promise<any> {
    if (throwOnSideEffect) throw new Error(NO_READ_ONLY_MODE);
    const place = contextId === undefined ? { context } : decode<Place>(contextId);
    return this.translate(await this.connection.send("script.evaluate", { expression, awaitPromise, target: omitEmpty(place) }), place, returnByValue);
  }

  private async callOn({ objectId, functionDeclaration, arguments: values = [], returnByValue = false }: any): Promise<any> {
    const handle = decode<Handle>(objectId);
    const answer = await this.connection.send("script.callFunction", {
      functionDeclaration,
      awaitPromise: true,
      target: omitEmpty(handle),
      this: { sharedId: handle.sharedId },
      arguments: values.map(({ value }: { value: number }) => ({ type: "number", value })),
    });
    return this.translate(answer, handle, returnByValue);
  }

  private translate({ result, exceptionDetails }: any, place: Place, returnByValue: boolean): any {
    if (exceptionDetails) return { result: { type: "undefined" }, exceptionDetails: { text: exceptionDetails.text, exception: { description: exceptionDetails.text } } };
    if (returnByValue) return { result: { type: result.type, value: toPlainValue(result) } };
    return { result: { type: result.type, ...(result.sharedId && { objectId: encode({ ...place, sharedId: result.sharedId }) }) } };
  }

  private async describeFrame(objectId: string): Promise<object> {
    const { sharedId, ...place } = decode<Handle>(objectId);
    const { result } = await this.connection.send("script.callFunction", { functionDeclaration: "(frame) => frame.contentWindow", awaitPromise: false, target: omitEmpty(place), arguments: [{ sharedId }] });
    return { node: { frameId: result.value.context } };
  }

  private async addPreload({ source, worldName, runImmediately }: any, context: string): Promise<object> {
    const functionDeclaration = `() => {\n${source}\n}`;
    const { script } = await this.connection.send("script.addPreloadScript", { functionDeclaration, contexts: [context], ...(worldName && { sandbox: worldName }) });
    if (runImmediately) await this.connection.send("script.callFunction", { functionDeclaration, awaitPromise: false, target: omitEmpty({ context, sandbox: worldName }) });
    return { identifier: script };
  }

  private async addBinding(name: string, context: string, sandbox?: string): Promise<void> {
    const functionDeclaration = `(send) => (${installBinding})(${JSON.stringify(name)}, send)`;
    const channel = [{ type: "channel", value: { channel: name } }];
    const { script } = await this.connection.send("script.addPreloadScript", { functionDeclaration, arguments: channel, contexts: [context], ...(sandbox && { sandbox }) });
    this.bindings.set(`${context} ${name}`, { script, sandbox });
    await this.connection.send("script.callFunction", { functionDeclaration, arguments: channel, awaitPromise: false, target: omitEmpty({ context, sandbox }) });
  }

  private async removeBinding(name: string, context: string): Promise<void> {
    const key = `${context} ${name}`;
    const binding = this.bindings.get(key);
    if (!binding) return;
    this.bindings.delete(key);
    await this.connection.send("script.removePreloadScript", { script: binding.script });
    await this.connection.send("script.evaluate", { expression: `delete globalThis[${JSON.stringify(name)}]`, awaitPromise: false, target: omitEmpty({ context, sandbox: binding.sandbox }) });
  }
}
