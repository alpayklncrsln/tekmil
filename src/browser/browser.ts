import type { Settings } from "../config/settings.js";
import { poll } from "../shared/time.js";
import type { CdpClient } from "./cdp-client.js";
import { resolveExecutable } from "./browser-choice.js";
import { engineFor } from "./browser-engine.js";
import { BrowserProcess } from "./browser-process.js";
import { createProfile, removeProfile } from "./profile.js";
import { Session } from "./session.js";

const EXIT_TIMEOUT_MS = 3_000;
const PROCESS_POLL_MS = 50;

export class Browser {
  private constructor(
    private process: BrowserProcess,
    private profilePath: string,
    private client: CdpClient,
    private settings: Settings,
  ) {}

  static async launch(settings: Settings, isHidden = false): Promise<Browser> {
    const executable = await resolveExecutable(settings.browser);
    const profilePath = await createProfile(executable);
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
      return new Browser(process, profilePath, client, settings);
    } catch (error) {
      process.kill();
      await removeProfile(profilePath);
      throw error;
    }
  }

  get closed(): boolean {
    return this.client.closed;
  }

  openSession(settings = this.settings): Promise<Session> {
    return Session.open(this.client, settings);
  }

  async close(): Promise<void> {
    await this.client.send("Browser.close", {}, undefined, EXIT_TIMEOUT_MS).catch(() => {});
    if (!(await this.process.waitForExit(EXIT_TIMEOUT_MS))) this.process.kill();
    this.client.close();
    await removeProfile(this.profilePath);
  }
}
