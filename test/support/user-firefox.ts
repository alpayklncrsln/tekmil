import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BidiConnection } from "../../src/browser/firefox/bidi-connection.js";
import { firefoxEngine } from "../../src/browser/firefox/firefox-engine.js";
import { settingsSchema } from "../../src/config/settings.js";
import { poll } from "../../src/shared/time.js";

const START_TIMEOUT_MS = 45_000;
const PAGE_TIMEOUT_MS = 15_000;
const POLL_MS = 50;

type Tab = { context: string; url: string };

export class UserFirefox {
  private answered = new Set<string>();

  private constructor(private process: ChildProcess, readonly connection: BidiConnection) {}

  static async start(executable: string, dataDirectory: string): Promise<UserFirefox> {
    const profile = join(dataDirectory, "Profiles", "kisisel");
    await mkdir(profile, { recursive: true });
    await writeFile(join(dataDirectory, "profiles.ini"), "[Profile0]\nName=Kişisel\nIsRelative=1\nPath=Profiles/kisisel\n\n[Profile1]\nName=Boş\nIsRelative=1\nPath=Profiles/bos\n");
    const launching = await firefoxEngine.prepare(settingsSchema.parse({}), profile, false);
    const firefox = spawn(executable, launching.filter((argument) => argument !== "--no-remote"), { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" } });
    let output = "";
    firefox.stderr!.on("data", (chunk) => { output += chunk; });
    const address = await poll(() => firefoxEngine.findAddress(profile, output), { until: Boolean, timeoutMs: START_TIMEOUT_MS, intervalMs: POLL_MS });
    const connection = await BidiConnection.open(address!);
    await connection.send("session.new", { capabilities: {} });
    return new UserFirefox(firefox, connection);
  }

  async install(path: string): Promise<string> {
    return (await this.connection.send("webExtension.install", { extensionData: { type: "path", path } })).extension;
  }

  async listTabs(): Promise<Tab[]> {
    return (await this.connection.send("browsingContext.getTree", {})).contexts;
  }

  async openTab(url: string): Promise<string> {
    const { context } = await this.connection.send("browsingContext.create", { type: "tab" });
    await this.connection.send("browsingContext.navigate", { context, url, wait: "complete" });
    return context;
  }

  async answer(button: "allow" | "refuse"): Promise<void> {
    const findPage = async () => (await this.listTabs()).find(({ context, url }) => !this.answered.has(context) && /^moz-extension:.*connect\.html#/.test(url));
    const page = await poll(findPage, { until: Boolean, timeoutMs: PAGE_TIMEOUT_MS, intervalMs: POLL_MS });
    if (!page) throw new Error("the permission page did not open");
    this.answered.add(page.context);
    const expression = `document.readyState === "complete" && (document.querySelector("#${button}").click(), true)`;
    const isPressed = await poll(() => this.connection.send("script.evaluate", { expression, target: { context: page.context }, awaitPromise: false }).then(({ result }) => result?.value, () => false), { until: Boolean, timeoutMs: PAGE_TIMEOUT_MS, intervalMs: POLL_MS });
    if (!isPressed) throw new Error("the permission page could not be answered");
  }

  async close(): Promise<void> {
    const closed = new Promise((resolve) => this.process.once("exit", resolve));
    await this.connection.send("browser.close").catch(() => {});
    await closed;
  }
}
