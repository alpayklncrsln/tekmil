import { poll } from "../../shared/time.js";
import type { BidiConnection } from "./bidi-connection.js";

export type Emit = (method: string, params: object, sessionId?: string) => void;
export type Command = (params: any, context: string) => unknown;
export type Commands = Record<string, Command>;

type Context = { parent?: string; url: string; userContext: string };
type ContextInfo = { context: string; url: string; userContext: string; parent?: string | null; originalOpener?: string | null; children?: ContextInfo[] | null };

const FIRST_WINDOW_TIMEOUT_MS = 10_000;
const FIRST_WINDOW_POLL_MS = 50;
const SESSION_PREFIX = "session-";

export const toSessionId = (context: string): string => SESSION_PREFIX + context;
export const toContext = (sessionId: string): string => sessionId.slice(SESSION_PREFIX.length);

export class FirefoxTabs {
  private contexts = new Map<string, Context>();
  private attached = new Set<string>();

  constructor(private connection: BidiConnection, private emit: Emit) {
    connection.on("browsingContext.contextCreated", (info: ContextInfo) => {
      this.add(info);
      if (!info.parent && info.originalOpener) void this.announce(info);
    });
    connection.on("browsingContext.contextDestroyed", ({ context }: ContextInfo) => {
      this.contexts.delete(context);
      if (this.attached.delete(context)) emit("Target.detachedFromTarget", { sessionId: toSessionId(context), targetId: context });
    });
  }

  readonly commands: Commands = {
    "Target.setDiscoverTargets": () => ({}),
    "Target.setAutoAttach": () => ({}),
    "Target.createBrowserContext": async () => ({ browserContextId: (await this.connection.send("browser.createUserContext")).userContext }),
    "Target.disposeBrowserContext": ({ browserContextId }) => this.connection.send("browser.removeUserContext", { userContext: browserContextId }),
    "Target.createTarget": ({ browserContextId, background }) => this.create(browserContextId, background),
    "Target.attachToTarget": ({ targetId }) => this.attach(targetId),
    "Target.closeTarget": ({ targetId }) => this.connection.send("browsingContext.close", { context: targetId }),
    "Target.activateTarget": ({ targetId }) => this.connection.send("browsingContext.activate", { context: targetId }),
    "Target.getTargetInfo": async ({ targetId }) => ({ targetInfo: { targetId, type: "page", url: await this.readUrl(targetId) } }),
    "Page.getFrameTree": (_, context) => ({ frameTree: { frame: { id: context, url: this.urlOf(context) } } }),
  };

  async waitForFirstWindow(): Promise<void> {
    const isReady = async (): Promise<boolean> => {
      const { contexts } = await this.connection.send("browsingContext.getTree", {});
      if (!contexts.length) return false;
      const answers = await Promise.all(contexts.map(({ context }: ContextInfo) => this.connection.send("script.evaluate", { expression: "document.readyState", target: { context }, awaitPromise: false }).catch(() => undefined)));
      return answers.every((answer) => answer?.result?.value === "complete");
    };
    await poll(isReady, { until: Boolean, timeoutMs: FIRST_WINDOW_TIMEOUT_MS, intervalMs: FIRST_WINDOW_POLL_MS });
  }

  urlOf(context: string): string {
    return this.contexts.get(context)?.url ?? "";
  }

  userContextOf(context: string): string {
    return this.contexts.get(context)?.userContext ?? "default";
  }

  setUrl(context: string, url: string): void {
    const known = this.contexts.get(context);
    if (known) known.url = url;
  }

  topOf(context: string): string {
    const parent = this.contexts.get(context)?.parent;
    return parent ? this.topOf(parent) : context;
  }

  notify(context: string | null | undefined, method: string, params: object): void {
    if (!context) return;
    const top = this.topOf(context);
    if (this.attached.has(top)) this.emit(method, params, toSessionId(top));
  }

  private add({ context, url, userContext, parent, children }: ContextInfo): void {
    this.contexts.set(context, { url, userContext, parent: parent ?? undefined });
    children?.forEach((child) => this.add({ ...child, parent: context }));
  }

  private async create(userContext?: string, background = false): Promise<object> {
    const { context } = await this.connection.send("browsingContext.create", { type: "tab", background, userContext });
    return { targetId: context };
  }

  private async attach(context: string): Promise<object> {
    const { contexts } = await this.connection.send("browsingContext.getTree", { root: context });
    this.add(contexts[0]);
    this.attached.add(context);
    return { sessionId: toSessionId(context) };
  }

  private async readUrl(context: string): Promise<string> {
    return (await this.connection.send("browsingContext.getTree", { root: context, maxDepth: 0 })).contexts[0].url;
  }

  private async announce({ context, originalOpener }: ContextInfo): Promise<void> {
    const answer = await this.connection.send("script.evaluate", { expression: "window.opener !== null", target: { context }, awaitPromise: false }).catch(() => undefined);
    this.emit("Target.targetCreated", { targetInfo: { type: "page", targetId: context, openerId: originalOpener, canAccessOpener: answer?.result?.value === true } });
  }
}
