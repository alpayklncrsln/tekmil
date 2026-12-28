import type { Settings } from "../config/settings.js";
import { poll } from "../shared/time.js";
import type { CdpClient } from "./cdp-client.js";
import { resolveExecutable } from "./browser-choice.js";
import { engineFor } from "./browser-engine.js";
import { BrowserProcess } from "./browser-process.js";
import { createProfile, removeProfile, type BrowserProfile } from "./profile.js";
import { Session } from "./session.js";

const EXIT_TIMEOUT_MS = 3_000;
const PROCESS_POLL_MS = 50;

export class Browser {
  private constructor(
    private process: BrowserProcess,
    private profile: BrowserProfile,
    private client: CdpClient,
    private settings: Settings,
  ) {}

  static async launch(settings: Settings, isHidden = false): Promise<Browser> {
    const executable = await resolveExecutable(settings.browser);
    const profile = await createProfile(executable);
    const { path: profilePath } = profile;
    const engine = engineFor(executable);
    const process = BrowserProcess.start(executable, await engine.prepare(settings, profilePath, isHidden));
    try {
      const url = await poll(() => engine.findAddress(profilePath, process.recentOutput), {
        until: (value) => value !== undefined || process.hasFailed,
        timeoutMs: engine.startTimeoutMs,
        intervalMs: PROCESS_POLL_MS,
      });
      if (!url) throw await process.describeFailure(engine.startTimeoutMs);
      const client = await engine.connect(url);
      await client.send("Target.setDiscoverTargets", { discover: true });
      return new Browser(process, profile, client, settings);
    } catch (error) {
      process.kill();
      await removeProfile(profilePath);
      throw error;
    }
  }

  get closed(): boolean {
    return this.client.closed;
  }

  async openSession(settings = this.settings): Promise<Session> {
    const session = await Session.open(this.client, settings);
    session.files.landingDirectory = this.profile.landingDirectory;
    return session;
  }

  async close(): Promise<void> {
    await this.client.send("Browser.close", {}, undefined, EXIT_TIMEOUT_MS).catch(() => {});
    if (!(await this.process.waitForExit(EXIT_TIMEOUT_MS))) this.process.kill();
    this.client.close();
    await removeProfile(this.profile.path);
  }
}
