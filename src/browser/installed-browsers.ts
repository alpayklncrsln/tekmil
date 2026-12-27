import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const BROWSER_NAMES = ["chrome", "edge", "brave", "opera", "vivaldi", "chromium"] as const;

export type BrowserName = (typeof BROWSER_NAMES)[number];

export type InstalledBrowser = { name: BrowserName; title: string; path: string; dataDirectory?: string };

type KnownBrowser = { title: string; windowsId: RegExp; windowsPath: string; otherPaths: string[]; dataPaths?: { win32: string; darwin: string; linux: string } };

const KNOWN_BROWSERS: Record<BrowserName, KnownBrowser> = {
  chrome: {
    title: "Google Chrome",
    windowsId: /^ChromeHTML/i,
    windowsPath: "Google/Chrome/Application/chrome.exe",
    otherPaths: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"],
    dataPaths: { win32: "Google/Chrome/User Data", darwin: "Google/Chrome", linux: "google-chrome" },
  },
  edge: {
    title: "Microsoft Edge",
    windowsId: /^MSEdge/i,
    windowsPath: "Microsoft/Edge/Application/msedge.exe",
    otherPaths: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/usr/bin/microsoft-edge"],
    dataPaths: { win32: "Microsoft/Edge/User Data", darwin: "Microsoft Edge", linux: "microsoft-edge" },
  },
  brave: {
    title: "Brave",
    windowsId: /^Brave/i,
    windowsPath: "BraveSoftware/Brave-Browser/Application/brave.exe",
    otherPaths: ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser", "/usr/bin/brave-browser"],
    dataPaths: { win32: "BraveSoftware/Brave-Browser/User Data", darwin: "BraveSoftware/Brave-Browser", linux: "BraveSoftware/Brave-Browser" },
  },
  opera: {
    title: "Opera",
    windowsId: /^Opera/i,
    windowsPath: "Programs/Opera/opera.exe",
    otherPaths: ["/Applications/Opera.app/Contents/MacOS/Opera", "/usr/bin/opera"],
  },
  vivaldi: {
    title: "Vivaldi",
    windowsId: /^Vivaldi/i,
    windowsPath: "Vivaldi/Application/vivaldi.exe",
    otherPaths: ["/Applications/Vivaldi.app/Contents/MacOS/Vivaldi", "/usr/bin/vivaldi"],
  },
  chromium: {
    title: "Chromium",
    windowsId: /^Chromium/i,
    windowsPath: "Chromium/Application/chrome.exe",
    otherPaths: ["/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
  },
};

const DEFAULT_BROWSER_KEY = "HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice";

function findDataDirectory({ dataPaths }: KnownBrowser): string | undefined {
  const { LOCALAPPDATA } = process.env;
  if (!dataPaths) return undefined;
  if (process.platform === "win32") return LOCALAPPDATA && join(LOCALAPPDATA, dataPaths.win32);
  return process.platform === "darwin" ? join(homedir(), "Library/Application Support", dataPaths.darwin) : join(homedir(), ".config", dataPaths.linux);
}

export function findInstalledBrowsers(): InstalledBrowser[] {
  const { ProgramFiles, LOCALAPPDATA } = process.env;
  const roots = [ProgramFiles, ProgramFiles && `${ProgramFiles} (x86)`, LOCALAPPDATA].filter((root) => root !== undefined);
  return BROWSER_NAMES.flatMap((name) => {
    const { title, windowsPath, otherPaths } = KNOWN_BROWSERS[name];
    const path = [...roots.map((root) => join(root, windowsPath)), ...otherPaths].find((candidate) => existsSync(candidate));
    return path ? [{ name, title, path, dataDirectory: findDataDirectory(KNOWN_BROWSERS[name]) }] : [];
  });
}

async function readWindowsDefaultId(): Promise<string | undefined> {
  const { stdout } = await promisify(execFile)("reg", ["query", DEFAULT_BROWSER_KEY, "/v", "ProgId"], { windowsHide: true });
  return /REG_SZ\s+(\S+)/.exec(stdout)?.[1];
}

export function matchDefaultBrowser(browsers: InstalledBrowser[], windowsId: string | undefined): InstalledBrowser | undefined {
  return windowsId === undefined ? browsers[0] : browsers.find(({ name }) => KNOWN_BROWSERS[name].windowsId.test(windowsId));
}

export async function findDefaultBrowser(browsers: InstalledBrowser[]): Promise<InstalledBrowser | undefined> {
  const windowsId = process.platform === "win32" ? await readWindowsDefaultId().catch(() => undefined) : undefined;
  return matchDefaultBrowser(browsers, windowsId);
}
