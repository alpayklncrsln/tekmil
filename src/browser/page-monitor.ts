import type { Settings } from "../config/settings.js";
import type { PageTarget } from "./page-target.js";

const RESOURCE_TYPES = { image: "Image", font: "Font", media: "Media", stylesheet: "Stylesheet" } as const;

export class PageMonitor {
  loading = false;
  private notes: string[] = [];

  private constructor(private target: PageTarget, private settings: Settings) {}

  static async attach(target: PageTarget, settings: Settings): Promise<PageMonitor> {
    const monitor = new PageMonitor(target, settings);
    monitor.watchLoading();
    monitor.watchDialogs();
    monitor.watchHttpErrors();
    target.onNewTab(() => monitor.addNote("The page opened a new tab; only the first tab is controlled"));
    await Promise.all(["Page.enable", "Runtime.enable", "Network.enable"].map((method) => target.send(method)));
    await monitor.blockRequests();
    return monitor;
  }

  addNote(note: string): void {
    this.notes.push(note);
  }

  takeNotes(): string[] {
    return this.notes.splice(0);
  }

  private watchLoading(): void {
    const update = (loading: boolean) => ({ frameId }: { frameId: string }) => {
      if (frameId === this.target.mainFrameId) this.loading = loading;
    };
    this.target.on("Page.frameStartedLoading", update(true));
    this.target.on("Page.frameStoppedLoading", update(false));
  }

  private watchDialogs(): void {
    this.target.on("Page.javascriptDialogOpening", ({ type, message }) => {
      const needsDecision = type === "confirm" || type === "prompt";
      const accept = !needsDecision || this.settings.behavior.confirmDialogs === "accept";
      this.addNote(`${type} dialog ${accept ? "accepted" : "dismissed"}: ${message}`);
      this.target.send("Page.handleJavaScriptDialog", { accept }).catch(() => {});
    });
  }

  private watchHttpErrors(): void {
    this.target.on("Network.responseReceived", ({ type, frameId, response }) => {
      if (type === "Document" && frameId === this.target.mainFrameId && response.status >= 400) {
        this.addNote(`HTTP ${response.status}: ${response.url.split("?")[0]}`);
      }
    });
  }

  private async blockRequests(): Promise<void> {
    const { blockedResources, blockedUrls } = this.settings.network;
    const patterns = [
      ...blockedResources.map((resource) => ({ resourceType: RESOURCE_TYPES[resource] })),
      ...blockedUrls.map((urlPattern) => ({ urlPattern })),
    ];
    if (!patterns.length) return;
    this.target.on("Fetch.requestPaused", ({ requestId }) => {
      this.target.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
    });
    await this.target.send("Fetch.enable", { patterns });
  }
}
