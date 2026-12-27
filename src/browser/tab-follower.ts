import { poll } from "../shared/time.js";
import type { NewTab, PageTarget } from "./page-target.js";

const ADDRESS_TIMEOUT_MS = 2_000;
const POLL_MS = 25;

export class TabFollower {
  private following = 0;

  constructor(private target: PageTarget, private addNote: (note: string) => void) {
    target.onNewTab((tab) => void this.follow(tab));
    target.onTabChange((change) => {
      if (change === "closed") addNote("The window that the page opened was closed; the steps work on the first page again");
    });
  }

  get isBusy(): boolean {
    return this.following > 0;
  }

  private async enter(targetId: string): Promise<void> {
    await this.target.enterPopup(targetId);
    this.addNote("The page opened a window; the steps work in it until it closes");
    const isReady = async () => (await this.target.send("Runtime.evaluate", { expression: 'document.readyState === "complete" && location.href !== "about:blank"', returnByValue: true })).result.value;
    await poll(isReady, { until: Boolean, timeoutMs: ADDRESS_TIMEOUT_MS, intervalMs: POLL_MS });
  }

  private async follow({ targetId, canAccessOpener }: NewTab): Promise<void> {
    this.following++;
    try {
      if (canAccessOpener) return await this.enter(targetId);
      const url = await poll(() => this.target.describeTab(targetId), {
        until: (address) => /^https?:/.test(address),
        timeoutMs: ADDRESS_TIMEOUT_MS,
        intervalMs: POLL_MS,
      });
      if (!/^https?:/.test(url)) return this.addNote("The page opened a new tab without an address; only the first tab is controlled");
      await this.target.closeTab(targetId);
      await this.target.send("Page.navigate", { url });
      this.addNote("The page opened a new tab; it was opened in this tab instead");
    } catch {
      this.addNote("The page opened a new tab that could not be followed");
    } finally {
      this.following--;
    }
  }
}
