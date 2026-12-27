import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Settings } from "../config/settings.js";
import { toResolverRules } from "../shared/host-rules.js";
import { poll } from "../shared/time.js";
import { CdpClient } from "./cdp-client.js";
import { resolveExecutable } from "./browser-choice.js";
import { BrowserProcess } from "./browser-process.js";
import { createProfile, removeProfile } from "./profile.js";
import { Session } from "./session.js";

const LAUNCH_TIMEOUT_MS = 15_000;
const EXIT_TIMEOUT_MS = 3_000;
const PROCESS_POLL_MS = 50;
const HIDDEN_POSITION = -32_000;

function launchArguments({ browser, network }: Settings, profilePath: string, isHidden: boolean): string[] {
  const { headless, windowWidth, windowHeight, extraArguments } = browser;
  return [
    "--remote-debugging-port=0",
    `--user-data-dir=${profilePath}`,
    `--window-size=${windowWidth},${windowHeight}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--no-startup-window",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    ...(network.allowedHosts.length ? [`--host-resolver-rules=${toResolverRules(network.allowedHosts)}`] : []),
    ...(headless ? ["--headless=new"] : []),
    ...(isHidden ? [`--window-position=${HIDDEN_POSITION},${HIDDEN_POSITION}`] : []),
    ...extraArguments,
  ];
}

async function readDebuggerUrl(profilePath: string): Promise<string | undefined> {
  const content = await readFile(join(profilePath, "DevToolsActivePort"), "utf8").catch(() => "");
  const [port, path] = content.split("\n").map((line) => line.trim());
  return port && path ? `ws://127.0.0.1:${port}${path}` : undefined;
}

export class Browser {
  private constructor(
    private process: BrowserProcess,
    private profilePath: string,
    private client: CdpClient,
    private settings: Settings,
  ) {}

  static async launch(settings: Settings, isHidden = false): Promise<Browser> {
    const executable = await resolveExecutable(settings.browser);
    const profilePath = await createProfile();
    const process = BrowserProcess.start(executable, launchArguments(settings, profilePath, isHidden));
    try {
      const url = await poll(() => readDebuggerUrl(profilePath), {
        until: (value) => value !== undefined || process.hasFailed,
        timeoutMs: LAUNCH_TIMEOUT_MS,
        intervalMs: PROCESS_POLL_MS,
      });
      if (!url) throw await process.describeFailure(LAUNCH_TIMEOUT_MS);
      const client = await CdpClient.connect(url);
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
