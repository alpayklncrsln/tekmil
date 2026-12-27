import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { resolveExecutable } from "../src/browser/browser-choice.js";
import type { CdpClient } from "../src/browser/cdp-client.js";
import { ConnectedBrowser } from "../src/browser/connected-browser.js";
import { EXTENSION_DIRECTORY, EXTENSION_ID } from "../src/browser/extension-link.js";
import { settingsSchema } from "../src/config/settings.js";
import { poll } from "../src/shared/time.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { startHardSite } from "./support/hard-site.js";
import { startPipedBrowser } from "./support/piped-browser.js";

let site: FixtureSite;
let hardSite: Awaited<ReturnType<typeof startHardSite>>;
let directory: string;
let user: ChildProcess;
let client: CdpClient;

const settingsFor = (profile = "") => settingsSchema.parse({ browser: { connect: "extension", profile, userDataDirectory: join(directory, "user") } });

type Target = { targetId: string; url: string; type: string };

const listPages = async (): Promise<Target[]> => (await client.send("Target.getTargets")).targetInfos.filter(({ type }: Target) => type === "page");

const answered = new Set<string>();

async function answer(button: "allow" | "refuse"): Promise<void> {
  const findPage = async () => (await listPages()).find(({ targetId, url }) => !answered.has(targetId) && url.startsWith(`chrome-extension://${EXTENSION_ID}/connect.html#`));
  const page = await poll(findPage, { until: Boolean, timeoutMs: 15_000, intervalMs: 50 });
  assert.ok(page, "the permission page did not open");
  answered.add(page.targetId);
  const { sessionId } = await client.send("Target.attachToTarget", { targetId: page.targetId, flatten: true });
  const press = async () => (await client.send("Runtime.evaluate", { expression: `document.readyState === "complete" && (document.querySelector("#${button}").click(), true)`, returnByValue: true }, sessionId)).result.value;
  assert.ok(await poll(press, { until: Boolean, timeoutMs: 5_000, intervalMs: 50 }));
}

async function connect(): Promise<ConnectedBrowser> {
  const [browser] = await Promise.all([ConnectedBrowser.connect(settingsFor("Default")), answer("allow")]);
  return browser;
}

async function runIn(browser: ConnectedBrowser, steps: Step[]) {
  const report = await runTask(await browser.openSession(), steps);
  assert.equal(report.status, "done", report.reason);
  return report;
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-extension-"));
  site = await startFixtureSite();
  hardSite = await startHardSite();
  await mkdir(join(directory, "user"));
  await writeFile(join(directory, "user", "Local State"), JSON.stringify({ profile: { info_cache: { Default: { name: "Kişisel" }, "Profile 1": { name: "İş" } } } }));
  ({ process: user, client } = startPipedBrowser(await resolveExecutable(settingsFor().browser), join(directory, "user")));
  assert.equal((await client.send("Extensions.loadUnpacked", { path: EXTENSION_DIRECTORY })).id, EXTENSION_ID);
});
after(async () => {
  site?.close();
  hardSite?.close();
  const closed = new Promise((resolve) => user?.once("exit", resolve));
  user?.kill();
  await closed;
  await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test("keeps the extension's name the same on every computer", async () => {
  const { key } = JSON.parse(await readFile(join(EXTENSION_DIRECTORY, "manifest.json"), "utf8"));
  const digits = createHash("sha256").update(Buffer.from(key, "base64")).digest("hex").slice(0, 32);
  assert.equal([...digits].map((digit) => String.fromCharCode(97 + parseInt(digit, 16))).join(""), EXTENSION_ID);
});

test("does not open anything before the user chose a profile", async () => {
  const before = (await listPages()).length;
  await assert.rejects(ConnectedBrowser.connect(settingsFor()), /has not chosen one/);
  assert.equal((await listPages()).length, before);
});

test("stops when the user refuses", async () => {
  const [result] = await Promise.allSettled([ConnectedBrowser.connect(settingsFor("Default")), answer("refuse")]);
  assert.equal(result.status, "rejected");
  assert.match(String((result as PromiseRejectedResult).reason), /refused the connection/);
});

test("works in its own tab with the user's cookies and closes only that tab", async () => {
  const { targetId } = await client.send("Target.createTarget", { url: `${site.url}/profile-mark?value=benim` });
  const browser = await connect();
  try {
    const report = await runIn(browser, [
      { goto: `${site.url}/profile-mark` },
      { read: { name: "mark", selector: "#mark" } },
      { goto: `${hardSite.url}/details` },
      { fill: { Ad: "Ada", Onay: true } },
      { mouse: { on: { button: "Dosya" }, double: true } },
      { read: { name: "log", selector: "#log" } },
    ]);
    assert.equal(report.data!.mark, "benim");
    assert.equal(report.data!.log, "çift;");
  } finally {
    await browser.close();
  }
  const isAlone = async () => !(await listPages()).some(({ url }) => url.includes("/details"));
  assert.ok(await poll(isAlone, { until: Boolean, timeoutMs: 5_000, intervalMs: 50 }));
  assert.ok((await listPages()).some((page) => page.targetId === targetId));
});

test("reaches no tab that it did not open", async () => {
  const browser = await connect();
  try {
    const { client: link } = browser as unknown as { client: CdpClient };
    await assert.rejects(link.send("Target.getTargets"), /not available through the extension/);
    await assert.rejects(link.send("Target.attachToTarget", { targetId: "tab-1" }), /No target/);
    await assert.rejects(link.send("Runtime.evaluate", { expression: "1" }, "tab-1"), /No target/);
  } finally {
    await browser.close();
  }
});

test("explains how to install the extension in a profile without it", { timeout: 40_000 }, async () => {
  await assert.rejects(ConnectedBrowser.connect(settingsFor("Profile 1")), /must install it there once/);
});
