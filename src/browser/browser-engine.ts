import type { Settings } from "../config/settings.js";
import type { CdpClient } from "./cdp-client.js";
import { chromiumEngine } from "./chromium-engine.js";
import { firefoxEngine } from "./firefox/firefox-engine.js";

export type BrowserEngine = {
  startTimeoutMs: number;
  prepare(settings: Settings, profilePath: string, isHidden: boolean): Promise<string[]>;
  findAddress(profilePath: string, output: string): Promise<string | undefined>;
  connect(address: string): Promise<CdpClient>;
};

const FIREFOX = /(?:firefox|librewolf|waterfox)[^/\\]*$/i;

export const isFirefox = (executable: string): boolean => FIREFOX.test(executable);

export const engineFor = (executable: string): BrowserEngine => (isFirefox(executable) ? firefoxEngine : chromiumEngine);
