import type { Settings } from "../config/settings.js";
import { findDefaultBrowser, findInstalledBrowsers, type BrowserName } from "./installed-browsers.js";

export type BrowserSelection = BrowserName | "default";

export type BrowserOptions = { selected: string; defaultTitle?: string; browsers: { name: BrowserName; title: string }[]; profiles?: { name: string; title: string }[] };

export async function resolveExecutable({ executablePath, name }: Settings["browser"]): Promise<string> {
  if (executablePath) return executablePath;
  const browsers = findInstalledBrowsers();
  const chosen = name === "default" ? await findDefaultBrowser(browsers) : browsers.find((browser) => browser.name === name);
  if (chosen) return chosen.path;
  if (!browsers.length) throw new Error("No Chromium-based browser is installed");
  const problem = name === "default" ? "The user's default browser is not Chromium-based" : `${name} is not installed`;
  throw new Error(`${problem}. Ask the user which one to use and pass it to \`watch\` as \`browser\`: ${browsers.map((browser) => browser.name).join(", ")}`);
}

export async function describeBrowserOptions({ executablePath, connect, name }: Settings["browser"]): Promise<BrowserOptions> {
  if (connect) return { selected: "custom", browsers: [] };
  const browsers = findInstalledBrowsers();
  return {
    selected: executablePath ? "custom" : name,
    defaultTitle: (await findDefaultBrowser(browsers))?.title,
    browsers: browsers.map((browser) => ({ name: browser.name, title: browser.title })),
  };
}
