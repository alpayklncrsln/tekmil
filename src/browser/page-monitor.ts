import type { Settings } from "../config/settings.js";
import type { PageTarget } from "./page-target.js";
import { TabFollower } from "./tab-follower.js";

export type DialogAnswer = { accept: boolean; text?: string };

export class PageMonitor {
  refusedDialogs: string[] = [];
  mainResponse?: { status: number; headers: Record<string, string> };
  private isPageLoading = false;
  private usableSince?: number;
  private tabs?: TabFollower;
  private notes: string[] = [];
  private dialogAnswer?: DialogAnswer;

  private constructor(private target: PageTarget, private settings: Settings) {}

  static async attach(target: PageTarget, settings: Settings): Promise<PageMonitor> {
    const monitor = new PageMonitor(target, settings);
    monitor.watchLoading();
    monitor.watchDialogs();
    monitor.watchHttpErrors();
    if (settings.behavior.newTabs === "follow") monitor.tabs = new TabFollower(target, (note) => monitor.addNote(note));
    else target.onNewTab(() => monitor.addNote("The page opened a new tab; only the first tab is controlled"));
    await Promise.all(["Page.enable", "Runtime.enable", "Network.enable"].map((method) => target.send(method)));
    return monitor;
  }

  get loading(): boolean {
    const isPastGrace = this.usableSince !== undefined && Date.now() - this.usableSince >= this.settings.timing.loadGraceMs;
    return (this.isPageLoading && !isPastGrace) || Boolean(this.tabs?.isBusy);
  }

  get isIncomplete(): boolean {
    return this.isPageLoading;
  }

  addNote(note: string): void {
    this.notes.push(note);
  }

  answerNextDialog(answer?: DialogAnswer): void {
    this.dialogAnswer = answer;
  }

  takeNotes(): string[] {
    this.refusedDialogs = [];
    return this.notes.splice(0);
  }

  private watchLoading(): void {
    const update = (loading: boolean) => ({ frameId }: { frameId: string }) => {
      if (frameId !== this.target.mainFrameId) return;
      this.isPageLoading = loading;
      this.usableSince = undefined;
    };
    this.target.on("Page.frameStartedLoading", update(true));
    this.target.on("Page.frameStoppedLoading", update(false));
    this.target.on("Page.domContentEventFired", () => { this.usableSince = Date.now(); });
    this.target.onTabChange(() => { this.isPageLoading = false; });
  }

  private watchDialogs(): void {
    this.target.onEveryTab("Page.javascriptDialogOpening", ({ type, message }, respond) => {
      const needsDecision = type === "confirm" || type === "prompt";
      const planned = needsDecision ? this.dialogAnswer : undefined;
      if (needsDecision) this.dialogAnswer = undefined;
      const accept = planned?.accept ?? (!needsDecision || this.settings.behavior.confirmDialogs === "accept");
      const advice = accept || planned ? "" : '; to accept it, put {"dialog":{"accept":true}} before that step';
      if (!accept && !planned) this.refusedDialogs.push(message);
      this.addNote(`${type} dialog ${accept ? "accepted" : "dismissed"}: ${message}${advice}`);
      respond("Page.handleJavaScriptDialog", { accept, ...(planned?.text !== undefined && { promptText: planned.text }) }).catch(() => {});
    });
  }

  private watchHttpErrors(): void {
    this.target.on("Network.responseReceived", ({ type, frameId, response }) => {
      if (type !== "Document" || frameId !== this.target.mainFrameId) return;
      this.mainResponse = response;
      if (response.status >= 400) this.addNote(`HTTP ${response.status}: ${response.url.split("?")[0]}`);
    });
  }
}
