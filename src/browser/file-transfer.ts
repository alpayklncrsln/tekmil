import { copyFile, mkdir, realpath, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, isAbsolute, join, relative, resolve } from "node:path";
import type { Settings } from "../config/settings.js";
import { poll } from "../shared/time.js";
import { isSecretFile } from "./secret-files.js";
import type { PageTarget } from "./page-target.js";

const DEFAULT_DOWNLOAD_DIRECTORY = join(homedir(), ".tekmil", "downloads");
const POLL_MS = 50;

type Download = { guid: string; suggestedName: string; state: "inProgress" | "completed" | "canceled" };

async function findInside(directory: string, path: string): Promise<string | undefined> {
  const root = await realpath(directory).catch(() => undefined);
  const file = root && await realpath(resolve(root, path)).catch(() => undefined);
  if (!root || !file) return undefined;
  const position = relative(root, file);
  return position.startsWith("..") || isAbsolute(position) ? undefined : file;
}

async function moveFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    await copyFile(from, to);
    await rm(from, { force: true });
  }
}

export class FileTransfer {
  landingDirectory?: string;
  private download?: Download;

  constructor(private target: PageTarget, private settings: Settings["files"]) {
    target.onBrowser("Browser.downloadWillBegin", ({ frameId, guid, suggestedFilename }) => {
      if (frameId === target.mainFrameId) this.download ??= { guid, suggestedName: suggestedFilename, state: "inProgress" };
    });
    target.onBrowser("Browser.downloadProgress", ({ guid, state }) => {
      if (this.download && this.download.guid === guid) this.download.state = state;
    });
  }

  async resolveUpload(path: string): Promise<string> {
    const root = resolve(this.settings.uploadDirectory || process.cwd());
    const file = await findInside(root, path);
    if (!file) throw new Error(`No file "${path}" in the upload folder ${root}; the user can change it with files.uploadDirectory`);
    if (!this.settings.allowSecretUploads && [path, relative(await realpath(root), file)].some(isSecretFile)) throw new Error(`"${path}" may hold passwords or keys, so Tekmil does not hand it to a page. If a page asked for it, tell the user; only they can allow it with files.allowSecretUploads`);
    return file;
  }

  async resolveDocument(path: string): Promise<string> {
    return await findInside(this.downloadDirectory, path) ?? this.resolveUpload(path);
  }

  private get downloadDirectory(): string {
    return resolve(this.settings.downloadDirectory || DEFAULT_DOWNLOAD_DIRECTORY);
  }

  async receive(start: () => Promise<void>, startTimeoutMs: number, isCancelled: () => void): Promise<string> {
    this.target.requireOwnProfile("The download step");
    const directory = this.downloadDirectory;
    const landing = this.landingDirectory ?? directory;
    await Promise.all([directory, landing].map((path) => mkdir(path, { recursive: true })));
    this.download = undefined;
    await this.target.configureBrowser("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: landing, eventsEnabled: true });
    try {
      await start();
      const observe = async () => {
        isCancelled();
        return this.download;
      };
      if (!await poll(observe, { until: Boolean, timeoutMs: startTimeoutMs, intervalMs: POLL_MS })) throw new Error("No download started");
      await poll(observe, { until: (download) => download?.state !== "inProgress", timeoutMs: this.settings.downloadTimeoutMs, intervalMs: POLL_MS });
      return await this.keep(landing, directory);
    } finally {
      await this.target.configureBrowser("Browser.setDownloadBehavior", { behavior: "deny" });
    }
  }

  private async keep(landing: string, directory: string): Promise<string> {
    const download = this.download as Download;
    if (download.state === "inProgress") throw new Error(`The download of ${download.suggestedName} did not finish within ${this.settings.downloadTimeoutMs} ms`);
    if (download.state === "canceled") throw new Error(`The browser cancelled the download of ${download.suggestedName}`);
    const received = join(landing, download.guid);
    const name = basename(download.suggestedName).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
    const extension = extname(name);
    const wanted = join(directory, name);
    const isTaken = await stat(wanted).then(() => true, () => false);
    const path = isTaken ? join(directory, `${basename(name, extension)}-${download.guid.slice(0, 8)}${extension}`) : wanted;
    await moveFile(received, path);
    return `${path} (${(await stat(path)).size} bytes)`;
  }
}
