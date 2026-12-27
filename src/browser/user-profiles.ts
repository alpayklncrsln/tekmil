import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { Settings } from "../config/settings.js";
import { poll } from "../shared/time.js";
import { isFirefox } from "./browser-engine.js";
import { resolveExecutable } from "./browser-choice.js";
import type { CdpClient } from "./cdp-client.js";
import { AUTOMATIC, EXTENSION, parseConnectAddress, type ConnectAddress } from "./connect-address.js";
import { readFirefoxProfiles } from "./firefox/firefox-profiles.js";
import { findDefaultBrowser, findInstalledBrowsers } from "./installed-browsers.js";

export type UserProfile = { directory: string; name: string };

export type UserInstallation = { executable: string; dataDirectory: string; isCustom?: boolean };

export type UserConnection = { address: ConnectAddress; installation?: UserInstallation };

type PageMarker = { type: string; url: string; browserContextId: string; targetId: string };

const OPEN_TIMEOUT_MS = 10_000;
const POLL_MS = 50;

async function findInstallations(browser: Settings["browser"]): Promise<UserInstallation[]> {
  if (browser.userDataDirectory) return [{ executable: await resolveExecutable(browser), dataDirectory: browser.userDataDirectory, isCustom: true }];
  const browsers = findInstalledBrowsers();
  const preferred = browser.name === "default" ? (await findDefaultBrowser(browsers))?.name : browser.name;
  return browsers
    .toSorted((first, second) => Number(second.name === preferred) - Number(first.name === preferred))
    .flatMap(({ path, dataDirectory }) => (dataDirectory ? [{ executable: path, dataDirectory }] : []));
}

async function readActiveAddress(dataDirectory: string): Promise<ConnectAddress | undefined> {
  const [port, path] = (await readFile(join(dataDirectory, "DevToolsActivePort"), "utf8").catch(() => "")).trim().split(/\r?\n/);
  return path ? parseConnectAddress(`ws://127.0.0.1:${port}${path}`) : undefined;
}

export async function findUserConnection(browser: Settings["browser"]): Promise<UserConnection | undefined> {
  const wanted = browser.connect === AUTOMATIC ? undefined : parseConnectAddress(browser.connect);
  for (const installation of await findInstallations(browser)) {
    const active = await readActiveAddress(installation.dataDirectory);
    if (active && (!wanted || active.host === wanted.host)) return { address: active, installation };
  }
  return wanted && { address: wanted };
}

export async function readUserProfiles({ executable, dataDirectory }: UserInstallation): Promise<UserProfile[]> {
  if (isFirefox(executable)) return readFirefoxProfiles(dataDirectory);
  const state = await readFile(join(dataDirectory, "Local State"), "utf8").then(JSON.parse).catch(() => undefined);
  const profiles: Record<string, { name?: string }> = state?.profile?.info_cache ?? {};
  const names = Object.values(profiles).map(({ name }) => name);
  const isUnique = (name?: string) => name && names.indexOf(name) === names.lastIndexOf(name);
  return Object.entries(profiles).map(([directory, { name }]) => ({ directory, name: isUnique(name) ? name! : `${name ?? ""} (${directory})`.trim() }));
}

export async function findUserInstallation(browser: Settings["browser"]): Promise<UserInstallation | undefined> {
  if (browser.connect !== EXTENSION) return (await findUserConnection(browser))?.installation;
  for (const installation of await findInstallations(browser)) if ((await readUserProfiles(installation)).length) return installation;
  return undefined;
}

export function describeProfileArguments({ executable, dataDirectory, isCustom }: UserInstallation, directory: string): string[] {
  if (isFirefox(executable)) return ["--profile", directory];
  return [...(isCustom ? [`--user-data-dir=${dataDirectory}`] : []), `--profile-directory=${directory}`];
}

export async function describeUserProfiles(browser: Settings["browser"]): Promise<UserProfile[]> {
  const installation = await findUserInstallation(browser);
  const profiles = installation ? await readUserProfiles(installation) : [];
  return profiles.length > 1 ? profiles : [];
}

export async function openUserProfile(client: CdpClient, installation: UserInstallation, directory: string): Promise<{ contextId: string; markerId: string }> {
  const mark = `/${randomUUID()}`;
  const server = createServer((_, response) => response.end("Tekmil"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${mark}`;
    execFile(installation.executable, [...describeProfileArguments(installation, directory), url], () => {});
    const findMarker = async (): Promise<PageMarker | undefined> => {
      const { targetInfos } = await client.send("Target.getTargets");
      return targetInfos.find((target: PageMarker) => target.type === "page" && target.url.endsWith(mark));
    };
    const marker = await poll(findMarker, { until: Boolean, timeoutMs: OPEN_TIMEOUT_MS, intervalMs: POLL_MS });
    if (!marker) throw new Error("The chosen profile could not be opened in the user's browser");
    return { contextId: marker.browserContextId, markerId: marker.targetId };
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
