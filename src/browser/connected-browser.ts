import type { Settings } from "../config/settings.js";
import type { MessageSocket } from "../shared/socket-server.js";
import { isFirefox } from "./browser-engine.js";
import type { Browser } from "./browser.js";
import { CdpClient } from "./cdp-client.js";
import { AUTOMATIC, BROWSER_PATH, EXTENSION, type ConnectAddress } from "./connect-address.js";
import { openExtensionLink } from "./extension-link.js";
import { FirefoxSocket } from "./firefox/firefox-socket.js";
import { Session } from "./session.js";
import { findUserConnection, findUserInstallation, openUserProfile, readUserProfiles, type UserInstallation, type UserProfile } from "./user-profiles.js";

export type BrowserHandle = Pick<Browser, "closed" | "openSession" | "close">;

const DISCOVERY_TIMEOUT_MS = 5_000;
const APPROVAL_TIMEOUT_MS = 45_000;
const NOT_FOUND = 404;
const HOW_TO_ALLOW = "The user must open their browser, allow remote debugging at chrome://inspect/#remote-debugging and accept the permission prompt for each connection; do not retry without asking them";
const ONLY_EXTENSION = "The user's own Firefox can only be reached through the Tekmil extension; set `browser.connect` to \"extension\"";
const PROFILE_NEEDED = "The user has several browser profiles and has not chosen one. Ask them to choose it in the menu at the top of the live view (open it with `watch`), then run again; only the user may choose";
const CONNECTION_LOST = "The user's browser was closed or ended the connection; the next run connects again. Browser connection is closed";

async function findBrowserPath({ host, path }: ConnectAddress): Promise<string> {
  if (path) return path;
  const response = await fetch(`http://${host}/json/version`, { redirect: "error", signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS) });
  if (response.status === NOT_FOUND) return BROWSER_PATH;
  const { webSocketDebuggerUrl } = await response.json() as { webSocketDebuggerUrl: string };
  const { pathname } = new URL(webSocketDebuggerUrl);
  if (!pathname.startsWith(`${BROWSER_PATH}/`)) throw new Error("This is not a browser's debugging address");
  return pathname;
}

function requireChoice(profiles: UserProfile[], chosen: string): void {
  if (profiles.length > 1 && !profiles.some(({ directory }) => directory === chosen)) throw new Error(PROFILE_NEEDED);
}

export class ConnectedBrowser implements BrowserHandle {
  private sessions = new Set<Session>();

  private contextId?: string;

  private constructor(private client: CdpClient, private settings: Settings, private installation?: UserInstallation) {}

  static async connect(settings: Settings, approvalTimeoutMs = APPROVAL_TIMEOUT_MS): Promise<ConnectedBrowser> {
    const { connect, profile, name } = settings.browser;
    if (connect === EXTENSION) return ConnectedBrowser.connectThroughExtension(settings, approvalTimeoutMs);
    if (name === "firefox") throw new Error(ONLY_EXTENSION);
    const connection = await findUserConnection(settings.browser);
    if (!connection) throw new Error(`No browser that allows a connection is open. ${HOW_TO_ALLOW}`);
    const { address, installation } = connection;
    const profiles = installation ? await readUserProfiles(installation) : [];
    requireChoice(profiles, profile);
    let client: CdpClient | undefined;
    try {
      const path = await findBrowserPath(address);
      client = await CdpClient.connect(`ws://${address.host}${path}`, { timeoutMs: approvalTimeoutMs, closedMessage: CONNECTION_LOST });
      await client.send("Target.setDiscoverTargets", { discover: true });
      return new ConnectedBrowser(client, settings, profiles.length > 1 ? installation : undefined);
    } catch (error) {
      client?.close();
      throw new Error(`Cannot connect to the user's browser at ${connect === AUTOMATIC ? address.host : connect}. ${HOW_TO_ALLOW}`, { cause: error });
    }
  }

  static overSocket(socket: MessageSocket, settings: Settings): ConnectedBrowser {
    return new ConnectedBrowser(new CdpClient(socket, CONNECTION_LOST), settings);
  }

  private static async connectThroughExtension(settings: Settings, approvalTimeoutMs: number): Promise<ConnectedBrowser> {
    const installation = await findUserInstallation(settings.browser);
    if (!installation) throw new Error("No browser with a user profile was found on this computer");
    const profiles = await readUserProfiles(installation);
    requireChoice(profiles, settings.browser.profile);
    const profile = profiles.length > 1 ? settings.browser.profile : profiles[0]!.directory;
    const socket = await openExtensionLink(installation, profile, approvalTimeoutMs);
    const link = isFirefox(installation.executable) ? await FirefoxSocket.throughExtension(socket) : socket;
    return new ConnectedBrowser(new CdpClient(link, CONNECTION_LOST), settings);
  }

  get closed(): boolean {
    return this.client.closed;
  }

  async openSession(settings = this.settings): Promise<Session> {
    const session = await this.openInProfile((contextId) => Session.open(this.client, settings, { contextId }));
    this.sessions.add(session);
    return session;
  }

  private async openInProfile(open: (contextId?: string) => Promise<Session>): Promise<Session> {
    if (!this.installation) return open();
    if (this.contextId) {
      const session = await open(this.contextId).catch(() => undefined);
      if (session) return session;
    }
    const { contextId, markerId } = await openUserProfile(this.client, this.installation, this.settings.browser.profile);
    try {
      const session = await open(contextId);
      this.contextId = contextId;
      return session;
    } finally {
      await this.client.send("Target.closeTarget", { targetId: markerId }).catch(() => {});
    }
  }

  async close(): Promise<void> {
    await Promise.all([...this.sessions].map((session) => session.close()));
    this.client.close();
  }
}
