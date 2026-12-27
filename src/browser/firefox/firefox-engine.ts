import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Settings } from "../../config/settings.js";
import type { BrowserEngine } from "../browser-engine.js";
import { CdpClient } from "../cdp-client.js";
import { FirefoxSocket } from "./firefox-socket.js";

const PREFERENCES = {
  "app.normandy.enabled": false,
  "app.update.auto": false,
  "app.update.checkInstallTime": false,
  "browser.aboutwelcome.enabled": false,
  "browser.dom.window.dump.enabled": false,
  "browser.newtabpage.enabled": false,
  "browser.sessionstore.resume_from_crash": false,
  "browser.shell.checkDefaultBrowser": false,
  "browser.startup.homepage": "about:blank",
  "browser.startup.homepage_override.mstone": "ignore",
  "browser.startup.page": 0,
  "browser.tabs.warnOnClose": false,
  "datareporting.healthreport.uploadEnabled": false,
  "datareporting.policy.dataSubmissionEnabled": false,
  "dom.min_background_timeout_value": 4,
  "dom.timeout.enable_budget_timer_throttling": false,
  "extensions.update.enabled": false,
  "network.captive-portal-service.enabled": false,
  "network.connectivity-service.enabled": false,
  "print.enabled": false,
  "toolkit.telemetry.reportingpolicy.firstRun": false,
  "trailhead.firstrun.didSeeAboutWelcome": true,
};
const NOWHERE = "PROXY 127.0.0.1:9";
const LISTENING = /WebDriver BiDi listening on (ws:\/\/\S+)/;

function decideProxy(host: string, allowed: string[], nowhere: string): string {
  const isAllowed = allowed.some((rule) => (rule.startsWith("*.") ? host.endsWith(rule.slice(1)) : host === rule));
  return isAllowed ? "DIRECT" : nowhere;
}

function limitHosts(allowedHosts: string[]): object {
  if (!allowedHosts.length) return {};
  const script = `function FindProxyForURL(url, host) { return (${decideProxy})(host, ${JSON.stringify(allowedHosts)}, ${JSON.stringify(NOWHERE)}); }`;
  return {
    "network.proxy.type": 2,
    "network.proxy.autoconfig_url": `data:application/x-ns-proxy-autoconfig;base64,${Buffer.from(script).toString("base64")}`,
    "network.proxy.allow_hijacking_localhost": true,
    "network.proxy.failover_direct": false,
  };
}

async function writePreferences(profilePath: string, { network }: Settings): Promise<void> {
  const lines = Object.entries({ ...PREFERENCES, ...limitHosts(network.allowedHosts) }).map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});`);
  await writeFile(join(profilePath, "user.js"), lines.join("\n"));
}

function launchArguments({ browser }: Settings, profilePath: string, isHidden: boolean): string[] {
  const { headless, windowWidth, windowHeight, extraArguments } = browser;
  return ["--remote-debugging-port=0", "--profile", profilePath, "--no-remote", `--width=${windowWidth}`, `--height=${windowHeight}`, ...(headless || isHidden ? ["--headless"] : []), ...extraArguments];
}

export const firefoxEngine: BrowserEngine = {
  startTimeoutMs: 45_000,
  prepare: async (settings, profilePath, isHidden) => {
    await writePreferences(profilePath, settings);
    return launchArguments(settings, profilePath, isHidden);
  },
  findAddress: async (_, output) => {
    const address = LISTENING.exec(output)?.[1];
    return address && `${address}/session`;
  },
  connect: async (address) => new CdpClient(await FirefoxSocket.open(address)),
};
