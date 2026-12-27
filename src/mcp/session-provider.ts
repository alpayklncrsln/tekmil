import { resolveExecutable, type BrowserSelection } from "../browser/browser-choice.js";
import { Browser } from "../browser/browser.js";
import { describeBrowserOptions, type BrowserOptions } from "../browser/browser-choice.js";
import { ConnectedBrowser, type BrowserHandle } from "../browser/connected-browser.js";
import type { Session } from "../browser/session.js";
import { describeUserProfiles } from "../browser/user-profiles.js";
import { browserSelectionSchema, saveBrowserSettings, type Settings, type WatchPlace } from "../config/settings.js";

type Workspace = { browser: BrowserHandle; sessions: Map<string, Session>; executable: string; hasWindow: boolean };

export const MAIN_SESSION = "main";

export class SessionProvider {
  private workspace?: Workspace;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private settings: Settings) {}

  get(name = MAIN_SESSION, browserName?: BrowserSelection): Promise<Session> {
    return this.enqueue(async () => {
      const { sessions, browser } = await this.prepareWorkspace(browserName);
      const known = sessions.get(name);
      if (known && !known.isClosed) return known;
      sessions.delete(name);
      const { maxSessions } = this.settings.parallel;
      if (sessions.size >= maxSessions) throw new Error(`At most ${maxSessions} sessions can be open (parallel.maxSessions); reuse one of these, or finish one with endSession: ${[...sessions.keys()].join(", ")}`);
      const session = await browser.openSession();
      sessions.set(name, session);
      return session;
    });
  }

  current(name = MAIN_SESSION): Session | undefined {
    return this.workspace?.browser.closed ? undefined : this.workspace?.sessions.get(name);
  }

  end(name = MAIN_SESSION): Promise<void> {
    return this.enqueue(async () => {
      const session = this.current(name);
      this.workspace?.sessions.delete(name);
      await session?.enqueue(() => session.close());
    });
  }

  showIn(place: WatchPlace): Promise<void> {
    this.settings.browser.watchIn = place;
    return place === "panel" ? Promise.resolve() : this.show();
  }

  canShow(name?: string): boolean {
    return Boolean(this.workspace?.hasWindow && this.current(name)?.isClosed === false);
  }

  show(name?: string): Promise<void> {
    return this.enqueue(async () => {
      if (this.canShow(name)) await this.current(name)!.show();
    });
  }

  async selectBrowser(name: BrowserSelection): Promise<void> {
    this.requireLaunching();
    await this.saveChoice({ name, executablePath: "" });
  }

  async describeChoices(): Promise<BrowserOptions> {
    const { browser } = this.settings;
    const profiles = browser.connect ? await describeUserProfiles(browser) : [];
    if (!profiles.length) return describeBrowserOptions(browser);
    const isKnown = profiles.some(({ directory }) => directory === browser.profile);
    return { selected: isKnown ? browser.profile : "", browsers: [], profiles: profiles.map(({ directory, name }) => ({ name: directory, title: name })) };
  }

  async choose(name: string): Promise<void> {
    if (!this.settings.browser.connect) return this.selectBrowser(browserSelectionSchema.parse(name));
    const profiles = await describeUserProfiles(this.settings.browser);
    if (!profiles.some(({ directory }) => directory === name)) throw new Error("Unknown profile");
    await this.saveChoice({ profile: name });
  }

  private async saveChoice(changes: Partial<Settings["browser"]>): Promise<void> {
    await saveBrowserSettings(changes);
    Object.assign(this.settings.browser, changes);
  }

  close(): Promise<void> {
    return this.enqueue(async () => this.workspace?.browser.close());
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job);
    this.queue = result.catch(() => {});
    return result;
  }

  private requireLaunching(): void {
    if (this.settings.browser.connect) throw new Error("Another browser cannot be chosen while the settings connect to the user's own browser (browser.connect)");
  }

  private async prepareWorkspace(browserName?: BrowserSelection): Promise<Workspace> {
    const { browser } = this.settings;
    if (browserName) this.requireLaunching();
    const hasWindow = Boolean(browser.connect) || !browser.headless || browser.watchIn !== "ask";
    const isHidden = browser.headless && browser.watchIn === "panel";
    const choice = { ...browser, headless: !hasWindow, ...(browserName && { name: browserName, executablePath: "" }) };
    const executable = browser.connect ? `${browser.connect} ${browser.profile}` : await resolveExecutable(choice);
    const { workspace } = this;
    if (workspace && !workspace.browser.closed && workspace.executable === executable && (workspace.hasWindow || !hasWindow)) return workspace;
    if (workspace) await this.retire(workspace);
    const opened = browser.connect ? await ConnectedBrowser.connect(this.settings) : await Browser.launch({ ...this.settings, browser: choice }, isHidden);
    this.workspace = { browser: opened, sessions: new Map(), executable, hasWindow };
    return this.workspace;
  }

  private async retire({ sessions, browser }: Workspace): Promise<void> {
    await Promise.all([...sessions.values()].map((session) => session.enqueue(async () => {})));
    await browser.close();
  }
}
