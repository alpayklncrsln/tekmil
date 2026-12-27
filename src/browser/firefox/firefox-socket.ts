import type { MessageSocket, SocketListener } from "../../shared/socket-server.js";
import { BidiConnection } from "./bidi-connection.js";
import { FirefoxEnvironment } from "./firefox-environment.js";
import { FirefoxExtensionFiles } from "./firefox-extension-files.js";
import { FirefoxFiles } from "./firefox-files.js";
import { FirefoxInput } from "./firefox-input.js";
import { watchLog } from "./firefox-log.js";
import { FirefoxNetwork } from "./firefox-network.js";
import { FirefoxPages } from "./firefox-pages.js";
import { FirefoxScripts } from "./firefox-scripts.js";
import { FirefoxStorage } from "./firefox-storage.js";
import { toContext, type Commands, FirefoxTabs } from "./firefox-tabs.js";
import { windowCommands } from "./firefox-windows.js";

const CAPABILITIES = { alwaysMatch: { acceptInsecureCerts: false, unhandledPromptBehavior: { default: "ignore" } } };
const TAB_GONE = /^DiscardedBrowsingContextError|^no such frame/;
const EVENTS = ["browsingContext", "network", "log", "script.message"];

export class FirefoxSocket implements MessageSocket {
  private receivers: SocketListener[] = [];
  private commands: Commands;

  private constructor(private connection: BidiConnection, private tabs: FirefoxTabs, parts: Commands[]) {
    this.commands = Object.assign({}, ...parts);
  }

  static async open(url: string): Promise<FirefoxSocket> {
    const socket = await FirefoxSocket.start(await BidiConnection.open(url));
    await socket.tabs.waitForFirstWindow();
    return socket;
  }

  static async throughExtension(link: MessageSocket): Promise<FirefoxSocket> {
    const connection = new BidiConnection(link);
    return FirefoxSocket.start(connection, [new FirefoxExtensionFiles(connection).commands]);
  }

  private static async start(connection: BidiConnection, replacements: Commands[] = []): Promise<FirefoxSocket> {
    const { capabilities: { userAgent } } = await connection.send("session.new", { capabilities: CAPABILITIES });
    let socket: FirefoxSocket | undefined;
    const emit = (method: string, params: object, sessionId?: string) => socket?.deliver({ method, params, sessionId });
    const tabs = new FirefoxTabs(connection, emit);
    const scripts = new FirefoxScripts(connection, tabs);
    const pages = new FirefoxPages(connection, tabs, scripts);
    const network = new FirefoxNetwork(connection, tabs, pages);
    const storage = new FirefoxStorage(connection, tabs, scripts);
    watchLog(connection, tabs);
    socket = new FirefoxSocket(connection, tabs, [
      tabs.commands,
      scripts.commands,
      pages.commands,
      network.commands,
      storage.commands,
      new FirefoxInput(connection, scripts).commands,
      new FirefoxEnvironment(connection, tabs, userAgent).commands,
      new FirefoxFiles(connection, storage, userAgent, emit).commands,
      windowCommands(connection),
      { "Log.enable": () => ({}) },
      ...replacements,
    ]);
    await connection.send("session.subscribe", { events: EVENTS });
    await network.start();
    return socket;
  }

  send(text: string): void {
    const { id, method, params, sessionId } = JSON.parse(text);
    void this.run(method, params, sessionId ? toContext(sessionId) : "").then(
      (result) => this.deliver({ id, result: result ?? {} }),
      (error: Error) => this.deliver({ id, error: { message: TAB_GONE.test(error.message) ? `The Firefox tab was already closed (${method})` : error.message } }),
    );
  }

  close(): void {
    this.connection.close();
  }

  addEventListener(type: "message" | "close", listener: SocketListener): void {
    if (type === "message") this.receivers.push(listener);
    else this.connection.onClose(() => listener({}));
  }

  private async run(method: string, params: object, context: string): Promise<unknown> {
    if (!Object.hasOwn(this.commands, method)) throw new Error(`${method} is not available in Firefox`);
    return this.commands[method](params, context);
  }

  private deliver(message: object): void {
    const data = JSON.stringify(message);
    this.receivers.forEach((listener) => listener({ data }));
  }
}
