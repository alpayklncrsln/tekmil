import type { Settings } from "../config/settings.js";
import type { PageApi, PageOptions, PictureArea, Target } from "../page/page-api.js";
import { readPageStorage, writePageStorage, type PageStorage } from "../page/browser-storage.js";
import { buildPageExpression } from "../page/page-expression.js";
import { NoResponse, PageCrashed, type Guard } from "../shared/interruption.js";
import { isHostAllowed } from "../shared/host-rules.js";
import { poll, sleep } from "../shared/time.js";
import { fetchFile, sendApiRequest, visitLink, type ApiRequest, type ApiResponse } from "./api-client.js";
import { ActionCapture } from "./action-capture.js";
import { BotWall, isBotWall } from "./bot-wall.js";
import type { CdpClient } from "./cdp-client.js";
import { Environment } from "./environment.js";
import { ErrorMonitor } from "./error-monitor.js";
import { PageLog } from "./page-log.js";
import { FakeSockets } from "./fake-sockets.js";
import { FileTransfer } from "./file-transfer.js";
import { FrameScope } from "./frame-scope.js";
import { LiveMessages } from "./live-messages.js";
import { PageMonitor } from "./page-monitor.js";
import { takePicture, type PictureSize } from "./page-picture.js";
import { PageTarget } from "./page-target.js";
import { Passkeys } from "./passkeys.js";
import { type ClickOptions, RemoteControl, type RemotePoint } from "./remote-control.js";
import { RequestInterceptor } from "./request-interceptor.js";
import { ScreenEmulator } from "./screen-emulator.js";
import { SourceLocator } from "./source-locator.js";
import { Touch, type SwipeDirection } from "./touch.js";
import { watchUserInput, type UserInputListener } from "./user-input.js";
import { VirtualClipboard } from "./virtual-clipboard.js";

export type Mark = PictureArea;
export type Witness = { located(target: Target): void; acting(): Promise<void> };

export type LoginState = PageStorage & { url: string; cookies: object[] };

const EMPTY_PAGE_PATH = "/tekmil-empty-page";

const LOADING_POLL_MS = 25;
const OPENING_PATIENCE = 2;
const RETRY_PAUSE_MS = 1_000;
const NO_ANSWER = "no answer in time";
const PASSING_FAILURES = /ERR_(NAME_NOT_RESOLVED|TIMED_OUT|CONNECTION_(RESET|CLOSED|TIMED_OUT)|EMPTY_RESPONSE|NETWORK_CHANGED|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE)|no answer in time/;

const READ_ONLY_REFUSAL = "`script` can only read; the browser refused code that may change the page. Use steps such as `click` or `type`";

export class Session {
  lastView?: string;
  readonly reportedErrors = new Set<string>();
  readonly remote: RemoteControl;
  readonly log: PageLog;
  readonly actions: ActionCapture;
  readonly sources: SourceLocator;
  readonly screen: ScreenEmulator;
  readonly environment: Environment;
  readonly files: FileTransfer;
  readonly live: LiveMessages;
  readonly passkeys: Passkeys;
  readonly clipboard: VirtualClipboard;
  readonly sockets: FakeSockets;
  private touch: Touch;
  readonly frame: FrameScope;
  private queue: Promise<unknown> = Promise.resolve();
  onUserInput?: UserInputListener;
  hasConditions = false;
  readonly typedSecrets = new Set<string>();
  readonly visitedHosts = new Set<string>();
  readonly actedHosts = new Set<string>();
  private guard?: Guard;
  private hasActed = false;
  private pausedMs = 0;

  private constructor(private client: CdpClient, private target: PageTarget, readonly monitor: PageMonitor, readonly errors: ErrorMonitor, readonly requests: RequestInterceptor, readonly settings: Settings) {
    this.remote = new RemoteControl(target, settings.timeline.frameQuality);
    this.log = new PageLog(target);
    this.actions = new ActionCapture(target, this.remote, this.pageOptions);
    this.frame = new FrameScope(target);
    this.live = new LiveMessages(target);
    this.clipboard = new VirtualClipboard(target);
    this.sockets = new FakeSockets(target);
    this.touch = new Touch(target);
    this.passkeys = new Passkeys(target);
    this.files = new FileTransfer(target, settings.files);
    this.screen = new ScreenEmulator(target, settings.screens);
    this.environment = new Environment(target, (language) => this.screen.setLanguage(language));
    this.sources = new SourceLocator(target, errors.documents);
  }

  static async open(client: CdpClient, settings: Settings, userProfile?: { contextId?: string; isHidden?: boolean }): Promise<Session> {
    const target = await (userProfile ? PageTarget.createInUserProfile(client, userProfile.contextId, userProfile.isHidden ?? settings.browser.watchIn === "panel") : PageTarget.create(client));
    try {
      const errors = await ErrorMonitor.attach(target);
      const monitor = await PageMonitor.attach(target, settings);
      const session = new Session(client, target, monitor, errors, await RequestInterceptor.attach(target, settings.network), settings);
      if (userProfile || !settings.browser.headless) await watchUserInput(target, (changesPage) => session.onUserInput?.(changesPage));
      return session;
    } catch (error) {
      await target.dispose();
      throw error;
    }
  }

  witness?: Witness;
  onLocated?: (target: Target) => Promise<void>;

  get canOpenSiblings(): boolean {
    return !this.target.isInUserProfile && !this.hasConditions;
  }

  openSibling(): Promise<Session> {
    return Session.open(this.client, this.settings, { contextId: this.target.contextId, isHidden: true });
  }

  show(): Promise<void> {
    return this.target.bringToFront();
  }

  enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job);
    this.queue = result.catch(() => {});
    return result;
  }

  async performOnce<T>(job: () => Promise<T>): Promise<T> {
    this.hasActed = false;
    try {
      return await job();
    } finally {
      this.hasActed = false;
    }
  }

  readonly now = (): number => Date.now() - this.pausedMs;

  private beginAction(): void {
    this.errors.beginAction();
    this.hasActed = true;
  }

  private async checkpoint(): Promise<void> {
    if (!this.hasActed) return this.guard?.throwIfInterrupted();
    const startedAt = Date.now();
    await this.guard?.waitUntilResumed();
    this.pausedMs += Date.now() - startedAt;
    if (this.guard?.isCurrentBlocked) this.guard.throwIfInterrupted();
  }

  async runGuarded<T>(guard: Guard, job: () => Promise<T>): Promise<T> {
    const stopLoading = () => void this.target.send("Page.stopLoading").catch(() => {});
    this.guard = guard;
    guard.stopSignal.addEventListener("abort", stopLoading);
    try {
      return await this.performOnce(job);
    } finally {
      guard.stopSignal.removeEventListener("abort", stopLoading);
      this.guard = undefined;
    }
  }

  callPage<K extends keyof PageApi>(method: K, ...args: Parameters<PageApi[K]>): Promise<Awaited<ReturnType<PageApi[K]>>> {
    return this.evaluate(buildPageExpression(method, args, this.pageOptions), (params) => this.frame.evaluate(params));
  }

  async readFilling(target: Target): Promise<ReturnType<PageApi["fieldFilling"]>> {
    const { result } = await this.frame.evaluate({ expression: buildPageExpression("fieldFilling", [target], this.pageOptions), awaitPromise: true, returnByValue: true });
    return result.value ?? "empty";
  }

  async showsText(text: string): Promise<boolean> {
    if (await this.callPage("hasText", text)) return true;
    const expression = buildPageExpression("hasText", [text], this.pageOptions);
    return this.frame.someInner((evaluate) => this.evaluate(expression, evaluate));
  }

  private get pageOptions(): PageOptions {
    const { behavior, report } = this.settings;
    return { nameMatching: behavior.nameMatching, viewMaxLength: report.viewMaxLength };
  }

  get isCrashed(): boolean {
    return this.target.isCrashed;
  }

  get isClosed(): boolean {
    return this.target.isClosed;
  }

  async location(): Promise<{ url: string; title: string }> {
    if (this.isCrashed) return { url: await this.target.describeTab(), title: "" };
    return this.evaluate("({ url: location.href, title: document.title })");
  }

  async navigate(url: string): Promise<void> {
    if (!/^https?:\/\//i.test(url)) throw new Error("Only http and https addresses can be opened");
    this.requireAllowedHost(url);
    await this.checkpoint();
    this.beginAction();
    this.frame.leave();
    this.monitor.mainResponse = undefined;
    const errorText = await this.open(url);
    if (errorText) throw new Error(`Cannot open the page: ${errorText}`);
    await this.settle(this.settings.timing.navigationTimeoutMs * OPENING_PATIENCE);
    await this.checkWidth();
    await this.checkRefusal();
  }

  private async open(url: string, isLastTry = false): Promise<string | undefined> {
    const { errorText } = await this.target.send("Page.navigate", { url }).catch((error: Error) => {
      if (isLastTry || !(error instanceof NoResponse)) throw error;
      return { errorText: NO_ANSWER };
    });
    this.guard?.throwIfStopped();
    if (isLastTry || !errorText || !PASSING_FAILURES.test(errorText)) return errorText;
    await sleep(RETRY_PAUSE_MS);
    return this.open(url, true);
  }

  private async checkRefusal(): Promise<void> {
    const { mainResponse } = this.monitor;
    if (!mainResponse || mainResponse.status < 400) return;
    const text = await this.evaluate("`${document.title} ${document.body?.innerText.slice(0, 3000) ?? \"\"}`");
    if (isBotWall(mainResponse, text)) throw new BotWall(mainResponse.status);
  }

  async settle(timeoutMs = this.settings.timing.navigationTimeoutMs): Promise<void> {
    await sleep(this.settings.timing.settleMs);
    const finished = await poll(async () => {
      if (this.isCrashed) throw new PageCrashed();
      this.guard?.throwIfStopped();
      return !this.monitor.loading;
    }, {
      until: Boolean,
      timeoutMs,
      intervalMs: LOADING_POLL_MS,
    });
    if (!finished) this.monitor.addNote(`${await this.target.describeTab()} was still loading after ${Math.round(timeoutMs / 1_000)} s; what was read from it may be incomplete`);
  }

  async finishDrawing(): Promise<void> {
    await sleep(this.settings.timing.settleMs);
  }

  async finishLoading(): Promise<void> {
    const { navigationTimeoutMs: timeoutMs } = this.settings.timing;
    await poll(async () => { await this.checkpoint(); return !this.monitor.isIncomplete; }, { until: Boolean, timeoutMs, intervalMs: LOADING_POLL_MS });
  }

  async click(x: number, y: number, options?: ClickOptions): Promise<void> {
    await this.witness?.acting();
    await this.checkpoint();
    this.beginAction();
    const point = await this.frame.toPagePoint(x, y);
    await this.remote.click(point.x, point.y, options);
    await this.settle();
  }

  async hover(x: number, y: number): Promise<void> {
    await this.witness?.acting();
    await this.checkpoint();
    this.beginAction();
    const point = await this.frame.toPagePoint(x, y);
    await this.remote.moveTo(point.x, point.y);
    await this.settle();
  }

  async pressKey(key: string, whileDown?: () => Promise<void>): Promise<void> {
    await this.checkpoint();
    this.beginAction();
    await this.remote.pressKey(key, whileDown);
    await this.settle();
  }

  async goBack(): Promise<void> {
    await this.checkpoint();
    this.beginAction();
    const { currentIndex, entries } = await this.target.send("Page.getNavigationHistory");
    const previous = entries[currentIndex - 1];
    if (!previous || !/^https?:/.test(previous.url)) throw new Error("There is no earlier page to go back to");
    this.frame.leave();
    await this.target.send("Page.navigateToHistoryEntry", { entryId: previous.id });
    await this.settle();
  }

  async dropFile(path: string, x: number, y: number): Promise<void> {
    const file = await this.files.resolveUpload(path);
    await this.witness?.acting();
    await this.checkpoint();
    this.beginAction();
    await this.remote.dropFile(file, await this.frame.toPagePoint(x, y));
    await this.settle();
  }

  async captureArea(area: PictureArea): Promise<Buffer> {
    const { data } = await this.target.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...area, scale: 1 } });
    return Buffer.from(data, "base64");
  }

  async replaceSelection(text: string, slowly = false): Promise<void> {
    await this.checkpoint();
    this.hasActed = true;
    if (text && slowly) await this.remote.typeKeys(text);
    else if (text) await this.remote.insertText(text);
    else await this.remote.pressKey("Delete");
  }

  async resetConditions(): Promise<void> {
    this.hasConditions = false;
    await this.screen.reset();
    await this.environment.reset();
    await this.passkeys.set(false);
    await this.clipboard.reset();
    await this.sockets.reset();
    this.live.clear();
    await this.requests.reset();
  }

  async drag(from: RemotePoint, to: RemotePoint): Promise<void> {
    await this.witness?.acting();
    await this.checkpoint();
    this.beginAction();
    await this.frame.toPagePoint(from.x, from.y);
    const destination = await this.frame.toPagePoint(to.x, to.y);
    await this.remote.drag(await this.frame.toPagePoint(from.x, from.y), destination);
    await this.settle();
  }

  async swipe(direction: SwipeDirection, point?: RemotePoint): Promise<void> {
    const screen = await this.prepareTouch();
    await this.touch.swipe(direction, await this.findCenter(screen, point), screen);
    await this.settle();
  }

  async pinch(scale: number, point?: RemotePoint): Promise<void> {
    const screen = await this.prepareTouch();
    await this.touch.pinch(scale, await this.findCenter(screen, point));
    await this.settle();
  }

  async runScript(code: string): Promise<unknown> {
    if (!this.settings.behavior.allowScripts) throw new Error("The settings do not allow `script` steps");
    this.target.requireOwnProfile("script");
    this.beginAction();
    const { navigationTimeoutMs } = this.settings.timing;
    const expired = sleep(navigationTimeoutMs).then(() => { throw new Error(`The script did not finish within ${navigationTimeoutMs} ms`); });
    const isRefused = (error: Error) => /possible side.effect/i.test(error.message);
    const readOnly = { awaitPromise: false, throwOnSideEffect: true };
    const expression = `(() => {\n${code}\n})()`;
    const answer = this.evaluate(expression, (params) => this.frame.evaluate({ ...params, ...readOnly })).catch((refusal: Error) => {
      if (!isRefused(refusal)) throw refusal;
      return this.evaluate(expression, (params) => this.frame.evaluateApart({ ...params, ...readOnly })).catch((error: Error) => {
        throw isRefused(error) || error instanceof ReferenceError ? new Error(READ_ONLY_REFUSAL) : error;
      });
    });
    return Promise.race([answer, expired]);
  }

  sendRequest(request: Omit<ApiRequest, "timeoutMs">): Promise<ApiResponse> {
    return sendApiRequest(this.target, { ...request, timeoutMs: this.settings.timing.navigationTimeoutMs }, (url) => this.requireAllowedHost(url));
  }

  visitLink(url: string, isPage: boolean): Promise<{ status: number; body?: string }> {
    return visitLink(url, isPage, this.settings.timing.navigationTimeoutMs, (address) => this.requireAllowedHost(address));
  }

  listLinks(): Promise<string[]> {
    return this.evaluate('[...document.querySelectorAll("a[href]")].map(({ href }) => href)');
  }

  isAllowedHost(url: string): boolean {
    return isHostAllowed(url, this.settings.network.allowedHosts);
  }

  fetchFile(url: string): Promise<Buffer> {
    return fetchFile(this.target, url, this.settings.files.downloadTimeoutMs, (address) => this.requireAllowedHost(address));
  }

  async readLogin(): Promise<LoginState> {
    this.target.requireOwnProfile("login.save");
    const { cookies } = await this.target.configureBrowser("Storage.getCookies", {});
    const { url } = await this.location();
    const saved: PageStorage = await this.evaluate(`(${readPageStorage})()`);
    if (saved.skipped) this.monitor.addNote(`${saved.skipped} records of the page's database could not be saved with the login`);
    return { url, cookies, ...saved };
  }

  async restoreLogin({ url, cookies, ...saved }: LoginState): Promise<void> {
    this.target.requireOwnProfile("login.use");
    await this.target.configureBrowser("Storage.setCookies", { cookies });
    const emptyPage = new URL(EMPTY_PAGE_PATH, url).href;
    await this.requests.mock({ url: emptyPage, body: "", delayMs: 0 });
    try {
      await this.navigate(emptyPage);
      await this.evaluate(`(${writePageStorage})(${JSON.stringify(saved)})`);
    } finally {
      await this.requests.removeMock(emptyPage);
    }
    await this.navigate(url);
  }

  async clearLogin(): Promise<void> {
    this.target.requireOwnProfile("login.clear");
    await this.target.configureBrowser("Storage.clearCookies", {});
    const { url } = await this.location();
    if (URL.canParse(url) && url.startsWith("http")) await this.target.send("Storage.clearDataForOrigin", { origin: new URL(url).origin, storageTypes: "local_storage,indexeddb" });
  }

  async download(x: number, y: number): Promise<string> {
    return this.files.receive(() => this.click(x, y), this.settings.timing.waitTimeoutMs, () => this.guard?.throwIfStopped());
  }

  async attachFile(path: string): Promise<void> {
    const file = await this.files.resolveUpload(path);
    await this.checkpoint();
    this.beginAction();
    const { result } = await this.frame.evaluate({ expression: "document.activeElement" });
    await this.frame.send("DOM.setFileInputFiles", { files: [file], objectId: result.objectId });
    await this.settle();
  }

  async captureScreenshot(): Promise<string> {
    const { data } = await this.target.send("Page.captureScreenshot", { format: "png" });
    return data;
  }

  async takePicture(size: PictureSize): Promise<string | undefined> {
    return (await takePicture(this.target, size))?.image;
  }

  async takeMarkedPicture(size: PictureSize, targets: Target[]): Promise<{ image: string; marks: Mark[] } | undefined> {
    const areas = targets.length ? await this.callPage("targetAreas", targets) : [];
    const picture = await takePicture(this.target, size);
    if (!picture) return undefined;
    const marks = await Promise.all(areas.map(async ({ x, y, width, height }) => {
      const corner = await this.frame.toPagePoint(x, y);
      return { x: corner.x / picture.width, y: corner.y / picture.height, width: width / picture.width, height: height / picture.height };
    }));
    return { image: picture.image, marks: marks.filter((mark) => mark.y < 1 && mark.y + mark.height > 0) };
  }

  async captureCopy(): Promise<string> {
    const { data } = await this.target.send("Page.captureSnapshot", { format: "mhtml" });
    return data;
  }

  async printPdf(): Promise<Buffer> {
    const { data } = await this.target.send("Page.printToPDF", { printBackground: true });
    return Buffer.from(data, "base64");
  }

  close(): Promise<void> {
    return this.target.dispose();
  }

  private async prepareTouch(): Promise<{ width: number; height: number }> {
    const { hasTouch, ...screen } = await this.evaluate("({ hasTouch: navigator.maxTouchPoints > 0, width: innerWidth, height: innerHeight })");
    if (!hasTouch) throw new Error('This screen has no touch; start with { "screen": "phone" } before goto');
    this.beginAction();
    return screen;
  }

  private async findCenter({ width, height }: { width: number; height: number }, point?: RemotePoint): Promise<RemotePoint> {
    return point ? this.frame.toPagePoint(point.x, point.y) : { x: width / 2, y: height / 2 };
  }

  private requireAllowedHost(url: string): void {
    const { allowedHosts } = this.settings.network;
    if (!isHostAllowed(url, allowedHosts)) throw new Error(`The settings only allow these sites: ${allowedHosts.join(", ")}`);
  }

  private async checkWidth(): Promise<void> {
    const { width, path } = await this.evaluate("({ width: document.documentElement.scrollWidth, path: location.pathname })");
    const problem = this.screen.describeOverflow(width, path);
    if (problem) this.monitor.addNote(problem);
  }

  private async evaluate(expression: string, send = (params: object) => this.target.send("Runtime.evaluate", params)): Promise<any> {
    await this.checkpoint();
    const { result, exceptionDetails } = await send({ expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description?.split("\n")[0] ?? exceptionDetails.text);
    }
    return result.value;
  }
}
