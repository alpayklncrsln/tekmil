import { chmod, mkdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { EXTENSION_ORIGIN } from "../browser/extension-link.js";
import { runProgram } from "../shared/run-program.js";

export const HOST_NAME = "io.github.alpayklncrsln.tekmil";
export const HOST_DIRECTORY = join(homedir(), ".tekmil", "host");

const REGISTRY_ROOTS = ["Google\\Chrome", "Microsoft\\Edge", "BraveSoftware\\Brave-Browser", "Chromium"];
const CONFIG_DIRECTORIES: Partial<Record<NodeJS.Platform, { root: string; browsers: string[] }>> = {
  linux: { root: ".config", browsers: ["google-chrome", "microsoft-edge", "BraveSoftware/Brave-Browser", "chromium"] },
  darwin: { root: "Library/Application Support", browsers: ["Google/Chrome", "Microsoft Edge", "BraveSoftware/Brave-Browser", "Chromium"] },
};

const quoteForBatch = (text: string) => `"${text.replaceAll("%", "%%")}"`;
const quoteForShell = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

export function describeLauncher(platform: NodeJS.Platform, node: string, program: string): { file: string; content: string } {
  return platform === "win32"
    ? { file: "tekmil-host.bat", content: `@echo off\r\nchcp 65001 >nul\r\n${quoteForBatch(node)} ${quoteForBatch(program)} host\r\n` }
    : { file: "tekmil-host.sh", content: `#!/bin/sh\nexec ${quoteForShell(node)} ${quoteForShell(program)} host\n` };
}

export const describeHost = (launcher: string): string =>
  `${JSON.stringify({ name: HOST_NAME, description: "Starts Tekmil for its browser extension", path: launcher, type: "stdio", allowed_origins: [`${EXTENSION_ORIGIN}/`] }, null, 2)}\n`;

async function announce(description: string): Promise<void> {
  if (process.platform === "win32") {
    const path = join(HOST_DIRECTORY, `${HOST_NAME}.json`);
    await writeFile(path, description);
    await Promise.all(REGISTRY_ROOTS.map((root) => runProgram("reg.exe", ["add", `HKCU\\Software\\${root}\\NativeMessagingHosts\\${HOST_NAME}`, "/ve", "/t", "REG_SZ", "/d", path, "/f"])));
    return;
  }
  const { root, browsers } = CONFIG_DIRECTORIES[process.platform] ?? CONFIG_DIRECTORIES.linux!;
  await Promise.all(browsers.map(async (browser) => {
    const directory = join(homedir(), root, browser);
    if (!(await stat(directory).catch(() => undefined))?.isDirectory()) return;
    const path = join(directory, "NativeMessagingHosts", `${HOST_NAME}.json`);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, description);
  }));
}

export async function registerNativeHost(program: string): Promise<void> {
  const { file, content } = describeLauncher(process.platform, process.execPath, program);
  const launcher = join(HOST_DIRECTORY, file);
  await mkdir(HOST_DIRECTORY, { recursive: true });
  await writeFile(launcher, content);
  await chmod(launcher, 0o755);
  await announce(describeHost(launcher));
}
