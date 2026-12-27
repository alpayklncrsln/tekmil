import type { BidiConnection } from "./bidi-connection.js";
import { readNetworkError } from "./firefox-errors.js";
import type { FirefoxScripts } from "./firefox-scripts.js";
import type { Commands, FirefoxTabs } from "./firefox-tabs.js";

const MAX_REMEMBERED = 200;

type History = { entries: string[]; index: number; length: number; movingTo?: number };
type Navigation = { context: string; navigation: string | null; url: string };

const NO_WEB_ARCHIVE = 'Firefox cannot save a page as MHTML; use {"archive":{"name":"…","format":"pdf"}}';
const READ_VIEWPORT = "(({ pageLeft, pageTop, width, height }) => ({ pageX: pageLeft, pageY: pageTop, clientWidth: width, clientHeight: height }))(visualViewport)";

export class FirefoxPages {
  private histories = new Map<string, History>();
  private commits = new Map<string, (errorText?: string) => void>();
  private failures = new Map<string, string>();
  private settled = new Map<string, string | undefined>();

  constructor(private connection: BidiConnection, private tabs: FirefoxTabs, private scripts: FirefoxScripts) {
    connection.on("browsingContext.navigationStarted", ({ context }: Navigation) => tabs.notify(context, "Page.frameStartedLoading", { frameId: context }));
    connection.on("browsingContext.navigationCommitted", (navigation: Navigation) => this.commit(navigation));
    connection.on("browsingContext.domContentLoaded", ({ context }: Navigation) => {
      if (tabs.topOf(context) === context) tabs.notify(context, "Page.domContentEventFired", {});
    });
    connection.on("browsingContext.load", ({ context }: Navigation) => tabs.notify(context, "Page.frameStoppedLoading", { frameId: context }));
    for (const event of ["navigationFailed", "navigationAborted", "downloadWillBegin"]) {
      connection.on(`browsingContext.${event}`, ({ context, navigation }: Navigation) => this.fail(context, navigation, event));
    }
    for (const event of ["historyUpdated", "fragmentNavigated"]) connection.on(`browsingContext.${event}`, ({ context, url }: Navigation) => void this.remember(context, url).catch(() => {}));
    connection.on("browsingContext.userPromptOpened", ({ context, type, message }) => tabs.notify(context, "Page.javascriptDialogOpening", { type, message }));
  }

  readonly commands: Commands = {
    "Page.enable": () => ({}),
    "Inspector.enable": () => ({}),
    "Page.navigate": ({ url }, context) => this.navigate(url, context),
    "Page.stopLoading": (_, context) => this.scripts.read(context, "stop()"),
    "Page.bringToFront": (_, context) => this.connection.send("browsingContext.activate", { context }),
    "Page.handleJavaScriptDialog": ({ accept, promptText }, context) => this.connection.send("browsingContext.handleUserPrompt", { context, accept, userText: promptText }),
    "Page.getNavigationHistory": (_, context) => {
      const { entries, index } = this.historyOf(context);
      return { currentIndex: index, entries: entries.map((url, id) => ({ id, url })) };
    },
    "Page.navigateToHistoryEntry": ({ entryId }, context) => {
      const history = this.historyOf(context);
      history.movingTo = entryId;
      return this.connection.send("browsingContext.traverseHistory", { context, delta: entryId - history.index });
    },
    "Page.getLayoutMetrics": async (_, context) => ({ cssVisualViewport: await this.scripts.read(context, READ_VIEWPORT) }),
    "Page.captureScreenshot": (params, context) => this.capture(params, context),
    "Page.startScreencast": () => ({}),
    "Page.captureSnapshot": () => { throw new Error(NO_WEB_ARCHIVE); },
    "Page.printToPDF": (_, context) => this.connection.send("browsingContext.print", { context, background: true }),
  };

  noteFailure(navigation: string, errorText: string): void {
    this.failures.set(navigation, errorText);
  }

  private async navigate(url: string, context: string): Promise<object> {
    const { navigation, errorText } = await this.connection.send("browsingContext.navigate", { context, url, wait: "none" }).catch((error: Error) => {
      const known = readNetworkError(error);
      if (!known) throw error;
      return { errorText: known };
    });
    if (errorText) return { errorText };
    if (!navigation) return {};
    if (this.settled.has(navigation)) return this.describe(this.settled.get(navigation));
    const outcome = await new Promise<string | undefined>((resolve) => this.commits.set(navigation, resolve));
    this.commits.delete(navigation);
    return this.describe(outcome);
  }

  private describe(errorText?: string): object {
    return errorText ? { errorText } : {};
  }

  private settle(navigation: string | null, errorText?: string): void {
    if (!navigation) return;
    this.settled.set(navigation, errorText);
    if (this.settled.size > MAX_REMEMBERED) this.settled.delete(this.settled.keys().next().value!);
    this.commits.get(navigation)?.(errorText);
  }

  private commit({ context, navigation, url }: Navigation): void {
    this.tabs.setUrl(context, url);
    this.settle(navigation);
    void this.remember(context, url).catch(() => {});
    const isTop = this.tabs.topOf(context) === context;
    this.tabs.notify(context, "Page.frameNavigated", { frame: { id: context, url, ...(!isTop && { parentId: "parent" }) } });
  }

  private fail(context: string, navigation: string | null, event: string): void {
    const known = navigation ? this.failures.get(navigation) : undefined;
    this.settle(navigation, known ?? "net::ERR_ABORTED");
    if (event !== "navigationAborted") this.tabs.notify(context, "Page.frameStoppedLoading", { frameId: context });
  }

  private historyOf(context: string): History {
    const known = this.histories.get(context) ?? { entries: ["about:blank"], index: 0, length: 1 };
    this.histories.set(context, known);
    return known;
  }

  private async remember(context: string, url: string): Promise<void> {
    if (this.tabs.topOf(context) !== context) return;
    this.tabs.setUrl(context, url);
    const history = this.historyOf(context);
    if (history.movingTo !== undefined) {
      history.index = history.movingTo;
      history.movingTo = undefined;
      return;
    }
    const length = await this.scripts.read(context, "history.length");
    const back = history.entries.lastIndexOf(url, history.index - 1);
    if (length > history.length || history.index + 1 < history.entries.length && length === history.index + 2) {
      history.entries = [...history.entries.slice(0, history.index + 1), url];
      history.index++;
    } else if (back >= 0 && history.entries[history.index] !== url) history.index = back;
    else history.entries[history.index] = url;
    history.length = length;
  }

  private async capture({ format, quality, clip }: any, context: string): Promise<object> {
    const type = `image/${format}`;
    return this.connection.send("browsingContext.captureScreenshot", {
      context,
      format: { type, ...(quality !== undefined && { quality: (quality * Math.min(clip?.scale ?? 1, 1)) / 100 }) },
      ...(clip && { origin: "document", clip: { type: "box", x: clip.x, y: clip.y, width: clip.width, height: clip.height } }),
    });
  }
}
