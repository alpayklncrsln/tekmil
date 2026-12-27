import { PageCrashed, PopupClosed, TabClosed } from "../shared/interruption.js";
import { poll } from "../shared/time.js";
import type { CdpClient } from "./cdp-client.js";

const CLOSE_TIMEOUT_MS = 3_000;
const SMALLEST_SCREENCAST = { format: "jpeg", quality: 1, maxWidth: 10, maxHeight: 10 };
const POLL_MS = 25;
const OFF_SCREEN = -10_000;
const SHOWN_POSITION = { left: 60, top: 40 };
const INPUT_TOLERANCE_MS = 150;
const MAX_REMEMBERED_INPUTS = 200;
const SETUP = /^(?:Emulation\.|Runtime\.addBinding|Page\.addScriptToEvaluateOnNewDocument|Target\.setAutoAttach|Network\.emulate)|\.(?:enable|disable)$/;
const NEEDS_LIVING_PAGE = /^(?:Runtime|Input|DOM)\.|^Page\.(?:capture|print)/;

const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: false, flatten: true };

type Tab = { targetId: string; sessionId: string; mainFrameId: string };
export type NewTab = { targetId: string; canAccessOpener: boolean };
type SetupParams = { source?: string; name?: string };

export class PageTarget {
  isCrashed = false;
  isClosed = false;
  private subscriptions: (() => void)[] = [];
  private children = new Map<string | undefined, string>();
  private popups: Tab[] = [];
  private setup = new Map<string, { method: string; params: object; identifier?: string }>();
  private tabListeners: ((change: "opened" | "closed") => void)[] = [];

  private inputs: { from: number; to: number }[] = [];

  private constructor(
    private client: CdpClient,
    readonly contextId: string | undefined,
    private main: Tab,
  ) {}

  wasSendingInput(at: number): boolean {
    return this.inputs.some(({ from, to }) => at >= from - INPUT_TOLERANCE_MS && at <= to + INPUT_TOLERANCE_MS);
  }

  private async trackInput<T>(sent: Promise<T>): Promise<T> {
    const input = { from: Date.now(), to: Infinity };
    this.inputs = [...this.inputs.slice(-MAX_REMEMBERED_INPUTS), input];
    try {
      return await sent;
    } finally {
      input.to = Date.now();
    }
  }

  private get active(): Tab {
    return this.popups.at(-1) ?? this.main;
  }

  get mainFrameId(): string {
    return this.active.mainFrameId;
  }

  static async create(client: CdpClient): Promise<PageTarget> {
    const { browserContextId } = await client.send("Target.createBrowserContext");
    const { targetId } = await client.send("Target.createTarget", { url: "about:blank", browserContextId });
    return PageTarget.attach(client, targetId, browserContextId);
  }

  static async createInUserProfile(client: CdpClient, browserContextId?: string, background = false): Promise<PageTarget> {
    const { targetId } = await client.send("Target.createTarget", { url: "about:blank", background, browserContextId });
    try {
      const target = await PageTarget.attach(client, targetId);
      await target.keepActiveInBackground();
      return target;
    } catch (error) {
      await client.send("Target.closeTarget", { targetId }).catch(() => {});
      throw error;
    }
  }

  private static async attach(client: CdpClient, targetId: string, contextId?: string): Promise<PageTarget> {
    const target = new PageTarget(client, contextId, await PageTarget.openTab(client, targetId));
    target.watchClosing();
    await target.watchCrashes();
    return target;
  }

  private static async openTab(client: CdpClient, targetId: string): Promise<Tab> {
    const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
    const { frameTree } = await client.send("Page.getFrameTree", {}, sessionId);
    return { targetId, sessionId, mainFrameId: frameTree.frame.id };
  }

  async enterPopup(targetId: string): Promise<void> {
    const popup = await PageTarget.openTab(this.client, targetId);
    await Promise.allSettled([...this.setup.values()].map(({ method, params }) => this.client.send(method, params, popup.sessionId)));
    this.popups.push(popup);
    this.tabListeners.forEach((listener) => listener("opened"));
  }

  onTabChange(listener: (change: "opened" | "closed") => void): void {
    this.tabListeners.push(listener);
  }

  private leavePopup(sessionId: string): void {
    const remaining = this.popups.filter((popup) => popup.sessionId !== sessionId);
    if (remaining.length === this.popups.length) return;
    this.popups = remaining;
    this.client.rejectSession(sessionId, new PopupClosed());
    this.tabListeners.forEach((listener) => listener("closed"));
  }

  private closePopups(): void {
    for (const { targetId, sessionId } of [...this.popups].reverse()) {
      this.closeTab(targetId).catch(() => {});
      this.leavePopup(sessionId);
    }
  }

  get isInUserProfile(): boolean {
    return this.contextId === undefined;
  }

  requireOwnProfile(feature: string): void {
    if (this.isInUserProfile) throw new Error(`${feature} is refused while connected to the user's own browser (browser.connect): it reaches their whole profile, not only this tab`);
  }

  send(method: string, params: object = {}, timeoutMs?: number): Promise<any> {
    if (this.isClosed) return Promise.reject(new TabClosed());
    if (this.isCrashed && NEEDS_LIVING_PAGE.test(method)) return Promise.reject(new PageCrashed());
    if (SETUP.test(method)) return this.configure(method, params);
    if (method === "Page.navigate") {
      this.isCrashed = false;
      this.closePopups();
    }
    if (method === "Page.removeScriptToEvaluateOnNewDocument" || method === "Runtime.removeBinding") return this.unconfigure(method, params);
    const sent = this.client.send(method, params, this.active.sessionId, timeoutMs);
    return method.startsWith("Input.") ? this.trackInput(sent).catch((error) => { if (!(error instanceof PopupClosed)) throw error; }) : sent;
  }

  private async configure(method: string, params: object): Promise<any> {
    const { source, name } = params as SetupParams;
    const key = `${method} ${source ?? name ?? ""}`;
    this.setup.delete(key);
    this.setup.set(key, { method, params });
    for (const { sessionId } of this.popups) this.client.send(method, params, sessionId).catch(() => {});
    const result = await this.client.send(method, params, this.main.sessionId);
    const entry = this.setup.get(key);
    if (entry) entry.identifier = result?.identifier;
    return result;
  }

  private unconfigure(method: string, params: { identifier?: string; name?: string }): Promise<any> {
    for (const [key, entry] of this.setup) {
      const isScript = params.identifier !== undefined && entry.identifier === params.identifier;
      if (isScript || key === `Runtime.addBinding ${params.name}`) this.setup.delete(key);
    }
    return this.client.send(method, params, this.main.sessionId);
  }

  onEveryTab(event: string, listener: (params: any, respond: (method: string, params: object) => Promise<any>) => void): void {
    this.subscriptions.push(this.client.on(event, (params, sessionId) => {
      if (![this.main, ...this.popups].some((tab) => tab.sessionId === sessionId)) return;
      listener(params, (method, answer) => this.client.send(method, answer, sessionId));
    }));
  }

  on(event: string, listener: (params: any) => void): () => void {
    const unsubscribe = this.client.on(event, (params, sessionId) => {
      if (sessionId === this.active.sessionId) listener(params);
    });
    this.subscriptions.push(unsubscribe);
    return unsubscribe;
  }

  hasChild(targetId: string): boolean {
    return this.findChild(targetId) !== undefined;
  }

  sendToChild(targetId: string, method: string, params: object): Promise<any> {
    return this.client.send(method, params, this.findChild(targetId));
  }

  private findChild(targetId: string): string | undefined {
    return [...this.children].find(([, id]) => id === targetId)?.[0];
  }

  async configureBrowser(method: string, params: object): Promise<any> {
    this.requireOwnProfile(method);
    return this.client.send(method, { ...params, browserContextId: this.contextId });
  }

  onBrowser(event: string, listener: (params: any) => void): void {
    this.subscriptions.push(this.client.on(event, (params, sessionId) => {
      if (sessionId === undefined) listener(params);
    }));
  }

  onAnywhere(event: string, listener: (params: any) => void): void {
    this.subscriptions.push(this.client.on(event, (params, sessionId) => {
      if (sessionId === this.active.sessionId || this.children.has(sessionId)) listener(params);
    }));
  }

  async followChildren(): Promise<void> {
    this.onAnywhere("Target.attachedToTarget", ({ sessionId, targetInfo }) => {
      this.children.set(sessionId, targetInfo.targetId);
      this.client.send("Runtime.enable", {}, sessionId).catch(() => {});
      this.client.send("Target.setAutoAttach", AUTO_ATTACH, sessionId).catch(() => {});
    });
    this.onAnywhere("Target.detachedFromTarget", ({ sessionId }) => this.children.delete(sessionId));
    await this.send("Target.setAutoAttach", AUTO_ATTACH);
  }

  async describeTab(targetId = this.active.targetId): Promise<string> {
    return (await this.client.send("Target.getTargetInfo", { targetId })).targetInfo.url;
  }

  closeTab(targetId: string): Promise<any> {
    return this.client.send("Target.closeTarget", { targetId });
  }

  onNewTab(listener: (tab: NewTab) => void): void {
    this.subscriptions.push(this.client.on("Target.targetCreated", ({ targetInfo }) => {
      const { type, targetId, openerId, canAccessOpener } = targetInfo;
      const isOurs = [this.main, ...this.popups].some((tab) => tab.targetId === openerId);
      if (type === "page" && isOurs) listener({ targetId, canAccessOpener: canAccessOpener && !this.isInUserProfile });
    }));
  }

  async bringToFront(): Promise<void> {
    const { targetId } = this.active;
    await this.placeOnScreen(targetId).catch(() => {});
    await this.client.send("Target.activateTarget", { targetId }).catch(() => {});
    await this.send("Page.bringToFront");
  }

  private async placeOnScreen(targetId: string): Promise<void> {
    const { windowId, bounds } = await this.client.send("Browser.getWindowForTarget", { targetId });
    if (bounds.windowState === "minimized") await this.client.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
    if (bounds.left < OFF_SCREEN) await this.client.send("Browser.setWindowBounds", { windowId, bounds: SHOWN_POSITION });
  }

  private async keepActiveInBackground(): Promise<void> {
    await this.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await this.send("Page.enable");
    await this.send("Page.startScreencast", SMALLEST_SCREENCAST);
  }

  private watchClosing(): void {
    this.onBrowser("Target.detachedFromTarget", ({ sessionId }) => {
      this.leavePopup(sessionId);
      if (sessionId !== this.main.sessionId) return;
      this.isClosed = true;
      this.client.rejectSession(sessionId, new TabClosed());
    });
  }

  private async watchCrashes(): Promise<void> {
    this.on("Inspector.targetCrashed", () => {
      this.isCrashed = true;
      this.client.rejectSession(this.active.sessionId, new PageCrashed());
    });
    await this.send("Inspector.enable");
  }

  async dispose(): Promise<void> {
    if (this.isInUserProfile) await this.closeOwnTab();
    this.subscriptions.forEach((unsubscribe) => unsubscribe());
    if (!this.isInUserProfile) await this.client.send("Target.disposeBrowserContext", { browserContextId: this.contextId }).catch(() => {});
  }

  private async closeOwnTab(): Promise<void> {
    if (this.isClosed || this.client.closed) return;
    await this.closeTab(this.main.targetId).catch(() => {});
    await poll(async () => this.isClosed || this.client.closed, { until: Boolean, timeoutMs: CLOSE_TIMEOUT_MS, intervalMs: POLL_MS });
  }
}
