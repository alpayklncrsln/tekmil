import type { Settings } from "../config/settings.js";
import type { PageApi } from "../page/page-api.js";
import { buildPageExpression } from "../page/page-expression.js";
import type { Guard } from "../shared/interruption.js";
import { poll, sleep } from "../shared/time.js";
import type { CdpClient } from "./cdp-client.js";
import { PageMonitor } from "./page-monitor.js";
import { PageTarget } from "./page-target.js";
import { RemoteControl } from "./remote-control.js";

const LOADING_POLL_MS = 25;

export class Session {
  readonly remote: RemoteControl;
  private queue: Promise<unknown> = Promise.resolve();
  private guard?: Guard;

  private constructor(private target: PageTarget, readonly monitor: PageMonitor, readonly settings: Settings) {
    this.remote = new RemoteControl(target, settings.timeline.frameQuality);
  }

  static async open(client: CdpClient, settings: Settings): Promise<Session> {
    const target = await PageTarget.create(client);
    return new Session(target, await PageMonitor.attach(target, settings), settings);
  }

  enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job);
    this.queue = result.catch(() => {});
    return result;
  }

  async runGuarded<T>(guard: Guard, job: () => Promise<T>): Promise<T> {
    const stopLoading = () => void this.target.send("Page.stopLoading").catch(() => {});
    this.guard = guard;
    guard.stopSignal.addEventListener("abort", stopLoading);
    try {
      return await job();
    } finally {
      guard.stopSignal.removeEventListener("abort", stopLoading);
      this.guard = undefined;
    }
  }

  callPage<K extends keyof PageApi>(method: K, ...args: Parameters<PageApi[K]>): Promise<Awaited<ReturnType<PageApi[K]>>> {
    const { behavior, report } = this.settings;
    const options = { nameMatching: behavior.nameMatching, viewMaxLength: report.viewMaxLength };
    return this.evaluate(buildPageExpression(method, args, options));
  }

  location(): Promise<{ url: string; title: string }> {
    return this.evaluate("({ url: location.href, title: document.title })");
  }

  async navigate(url: string): Promise<void> {
    if (!/^https?:\/\//i.test(url)) throw new Error("Only http and https addresses can be opened");
    this.guard?.throwIfInterrupted();
    const { errorText } = await this.target.send("Page.navigate", { url });
    this.guard?.throwIfStopped();
    if (errorText) throw new Error(`Cannot open the page: ${errorText}`);
    await this.settle();
  }

  async settle(): Promise<void> {
    await sleep(this.settings.timing.settleMs);
    const finished = await poll(async () => {
      this.guard?.throwIfStopped();
      return !this.monitor.loading;
    }, {
      until: Boolean,
      timeoutMs: this.settings.timing.navigationTimeoutMs,
      intervalMs: LOADING_POLL_MS,
    });
    if (!finished) this.monitor.addNote("The page was still loading when the navigation timeout passed");
  }

  async click(x: number, y: number): Promise<void> {
    this.guard?.throwIfInterrupted();
    await this.remote.click(x, y);
    await this.settle();
  }

  async replaceSelection(text: string): Promise<void> {
    this.guard?.throwIfInterrupted();
    if (text) await this.remote.insertText(text);
    else await this.remote.pressKey("Delete");
  }

  async captureScreenshot(): Promise<string> {
    const { data } = await this.target.send("Page.captureScreenshot", { format: "png" });
    return data;
  }

  close(): Promise<void> {
    return this.target.dispose();
  }

  private async evaluate(expression: string): Promise<any> {
    this.guard?.throwIfInterrupted();
    const { result, exceptionDetails } = await this.target.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description?.split("\n")[0] ?? exceptionDetails.text);
    }
    return result.value;
  }
}
