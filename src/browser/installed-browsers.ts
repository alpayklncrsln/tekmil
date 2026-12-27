import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const BROWSER_NAMES = ["chrome", "edge", "firefox", "brave", "opera", "vivaldi", "chromium"] as const;

export type BrowserName = (typeof BROWSER_NAMES)[number];

export type InstalledBrowser = { name: BrowserName; title: string; path: string; dataDirectory?: string };

type DefaultIdQuery = { command: string; parameters: string[]; pattern: RegExp };

type KnownBrowser = { title: string; systemId: RegExp; windowsPath: string; otherPaths: string[]; dataPaths?: { win32: string; darwin: string; linux: string } };

const KNOWN_BROWSERS: Record<BrowserName, KnownBrowser> = {
  chrome: {
    title: "Google Chrome",
    systemId: /^(ChromeHTML|(com\.)?google[-.]chrome)/i,
    windowsPath: "Google/Chrome/Application/chrome.exe",
    otherPaths: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"],
    dataPaths: { win32: "Google/Chrome/User Data", darwin: "Google/Chrome", linux: "google-chrome" },
  },
  edge: {
    title: "Microsoft Edge",
    systemId: /^(MSEdge|microsoft-edge|com\.microsoft\.edgemac)/i,
    windowsPath: "Microsoft/Edge/Application/msedge.exe",
    otherPaths: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/usr/bin/microsoft-edge"],
    dataPaths: { win32: "Microsoft/Edge/User Data", darwin: "Microsoft Edge", linux: "microsoft-edge" },
  },
  firefox: {
    title: "Mozilla Firefox",
    systemId: /^(org\.mozilla\.)?firefox/i,
    windowsPath: "Mozilla Firefox/firefox.exe",
    otherPaths: ["/Applications/Firefox.app/Contents/MacOS/firefox", "/usr/bin/firefox"],
    dataPaths: { win32: "../Roaming/Mozilla/Firefox", darwin: "Firefox", linux: "../.mozilla/firefox" },
  },
  brave: {
    title: "Brave",
    systemId: /^(com\.)?brave/i,
    windowsPath: "BraveSoftware/Brave-Browser/Application/brave.exe",
    otherPaths: ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser", "/usr/bin/brave-browser"],
    dataPaths: { win32: "BraveSoftware/Brave-Browser/User Data", darwin: "BraveSoftware/Brave-Browser", linux: "BraveSoftware/Brave-Browser" },
  },
  opera: {
    title: "Opera",
    systemId: /^(com\.)?opera/i,
    windowsPath: "Programs/Opera/opera.exe",
    otherPaths: ["/Applications/Opera.app/Contents/MacOS/Opera", "/usr/bin/opera"],
  },
  vivaldi: {
    title: "Vivaldi",
    systemId: /^(com\.)?vivaldi/i,
    windowsPath: "Vivaldi/Application/vivaldi.exe",
    otherPaths: ["/Applications/Vivaldi.app/Contents/MacOS/Vivaldi", "/usr/bin/vivaldi"],
  },
  chromium: {
    title: "Chromium",
    systemId: /^(org\.)?chromium/i,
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

const DEFAULT_ID_QUERIES: Partial<Record<NodeJS.Platform, DefaultIdQuery>> = {
  win32: { command: "reg", parameters: ["query", DEFAULT_BROWSER_KEY, "/v", "ProgId"], pattern: /REG_SZ\s+(\S+)/ },
  darwin: { command: "defaults", parameters: ["read", "com.apple.LaunchServices/com.apple.launchservices.secure", "LSHandlers"], pattern: /LSHandlerRoleAll = "?([\w.-]+)"?;\s+LSHandlerURLScheme = https;/ },
  linux: { command: "xdg-settings", parameters: ["get", "default-web-browser"], pattern: /(\S+)\.desktop/ },
};

export const parseDefaultId = (platform: NodeJS.Platform, output: string): string | undefined => DEFAULT_ID_QUERIES[platform]?.pattern.exec(output)?.[1];

async function readDefaultId(): Promise<string | undefined> {
  const query = DEFAULT_ID_QUERIES[process.platform];
  if (!query) return undefined;
  const { stdout } = await promisify(execFile)(query.command, query.parameters, { windowsHide: true });
  return parseDefaultId(process.platform, stdout);
}

export function matchDefaultBrowser(browsers: InstalledBrowser[], systemId: string | undefined): InstalledBrowser | undefined {
  return systemId === undefined ? browsers[0] : browsers.find(({ name }) => KNOWN_BROWSERS[name].systemId.test(systemId));
}

export async function findDefaultBrowser(browsers: InstalledBrowser[]): Promise<InstalledBrowser | undefined> {
  return matchDefaultBrowser(browsers, await readDefaultId().catch(() => undefined));
}
