import { resolveExecutable, type BrowserSelection } from "../browser/browser-choice.js";
import { Browser } from "../browser/browser.js";
import type { Session } from "../browser/session.js";
import { saveBrowserSelection, type Settings } from "../config/settings.js";

type Workspace = { browser: Browser; session: Session; executable: string };

export class SessionProvider {
  private workspace?: Promise<Workspace>;

  constructor(private settings: Settings) {}

  async get(): Promise<Session> {
    const executable = await resolveExecutable(this.settings.browser);
    const current = await this.settledWorkspace();
    if (!current || current.browser.closed || current.executable !== executable) this.workspace = this.open(executable, current);
    return (await this.workspace!).session;
  }

  async current(): Promise<Session | undefined> {
    const current = await this.settledWorkspace();
    return current?.browser.closed ? undefined : current?.session;
  }

  async selectBrowser(name: BrowserSelection): Promise<void> {
    await saveBrowserSelection(name);
    Object.assign(this.settings.browser, { name, executablePath: "" });
  }

  async close(): Promise<void> {
    await (await this.settledWorkspace())?.browser.close();
  }

  private settledWorkspace(): Promise<Workspace | undefined> {
    return this.workspace?.catch(() => undefined) ?? Promise.resolve(undefined);
  }

  private async open(executable: string, previous?: Workspace): Promise<Workspace> {
    await previous?.session.enqueue(() => previous.browser.close());
    const browser = await Browser.launch(this.settings);
    return { browser, session: await browser.openSession(), executable };
  }
}
