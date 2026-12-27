import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Settings } from "../config/settings.js";
import { toResolverRules } from "../shared/host-rules.js";
import type { BrowserEngine } from "./browser-engine.js";
import { CdpClient } from "./cdp-client.js";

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

export const chromiumEngine: BrowserEngine = {
  startTimeoutMs: 15_000,
  prepare: async (settings, profilePath, isHidden) => launchArguments(settings, profilePath, isHidden),
  findAddress: readDebuggerUrl,
  connect: (address) => CdpClient.connect(address),
};
