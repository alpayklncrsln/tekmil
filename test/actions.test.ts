import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { describeBrowserOptions } from "../src/browser/browser-choice.js";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

let site: FixtureSite;
let browser: Browser;
let session: Session;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-jobs-"));
  [site, browser] = await Promise.all([startFixtureSite(), Browser.launch(settingsSchema.parse({}))]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const open = (path: string): Step => ({ goto: site.url + path });
const readDevice: Step = { read: { name: "device", selector: "#device" } };

test("hovers to open a menu", async () => {
  const report = await runTask(session, [open("/gestures"), { hover: { button: "Menü" } }, { click: { link: "Alt menü" } }, { wait: { text: "Sipariş alındı" } }]);
  assert.equal(report.status, "done", report.reason);
});

test("presses a key in the focused field", async () => {
  const report = await runTask(session, [open("/gestures"), { type: { field: "Not", text: "selam" } }, { press: "Enter" }, { wait: { text: "gönderildi: selam" } }]);
  assert.equal(report.status, "done", report.reason);
});

test("scrolls to load more content, also inside a panel", async () => {
  const page = await runTask(session, [open("/gestures"), { scroll: "bottom" }, { wait: { text: "İkinci bölüm" } }]);
  assert.equal(page.status, "done", page.reason);
  const panel = await runTask(session, [open("/remote"), { scroll: "down" }, { scroll: "top" }, { scroll: "bottom" }]);
  assert.equal(panel.status, "done", panel.reason);
});

test("tries the same page on several screens and starts the next job on the ordinary one", async () => {
  const { attempts, reason } = await runTask(session, [{
    repeat: { values: ["phone", "tablet", "1440x900", "desktop"], steps: [{ screen: "{{value}}" }, open("/gestures") as never, readDevice as never] },
  }]);
  const devices = attempts?.[0].data?.map(({ device }) => String(device));
  assert.deepEqual(devices?.slice(0, 3), ["390 dokunmatik mobil", "820 dokunmatik genel", "1440 fare genel"], reason);
  await runTask(session, [{ screen: "phone" }, open("/gestures")]);
  const { data } = await runTask(session, [open("/gestures"), readDevice]);
  assert.deepEqual(String(data!.device), devices![3]);
});

test("reports content that does not fit the screen", async () => {
  const { notes } = await runTask(session, [{ screen: "phone" }, open("/wide")]);
  assert.match(notes!.join(), /^\/wide is \d+ px wide and does not fit the phone screen \(390 px\)$/);
  const fitting = await runTask(session, [{ screen: "phone" }, open("/gestures")]);
  assert.equal(fitting.notes, undefined);
});

test("names the known screens when one is unknown", async () => {
  const { reason } = await runTask(session, [{ screen: "saat" }]);
  assert.match(reason!, /Unknown screen "saat"; use desktop, phone, tablet/);
});

test("saves a job that succeeded and runs it again by name", async () => {
  const settingsPath = join(directory, "config.json");
  await writeFile(settingsPath, JSON.stringify({ jobs: { directory: join(directory, "jobs") } }));
  const mcp = await connectMcpClient(settingsPath);
  try {
    const failing = [open("/form"), { wait: { text: "asla", timeoutMs: 50 } }];
    await mcp.call("run", { steps: failing, saveAs: "bozuk" });
    assert.match((await mcp.call("run", { saved: "bozuk" })).text, /No saved job "bozuk"\. Saved jobs: none/);
    await mcp.call("run", { steps: [open("/form"), { wait: { text: "İletişim formu" } }], saveAs: "İletişim testi" });
    assert.match((await mcp.call("run", { saved: "İletişim testi" })).text, /^done 2\/2/);
    assert.equal((await mcp.call("run", { saved: "../config" })).failed, true);
    assert.equal((await mcp.call("run", {})).failed, true);
  } finally {
    await mcp.close();
  }
});

test("works inside iframes, from this site and from another one", async () => {
  const { status, reason, view } = await runTask(session, [
    open("/frames"),
    { frame: "Kart kutusu" },
    { type: { field: "Not", text: "4242" } }, { press: "Enter" }, { wait: { text: "gönderildi: 4242" } },
    { frame: "yerel" },
    { click: { button: "Say" } }, { wait: { text: "tık 1" } },
    { frame: "main" }, { wait: { text: "Ödeme" } },
  ], true);
  assert.equal(status, "done", reason);
  assert.match(view!, /\[iframe: Kart kutusu; enter it with a frame step\]/);
  assert.match((await runTask(session, [{ frame: "yok" }])).reason!, /No iframe matches "yok"/);
});

test("runs one job in several browsers", async (context) => {
  const { browsers } = await describeBrowserOptions(settingsSchema.parse({}).browser);
  const names = browsers.map(({ name }) => name).filter((name) => name !== "opera").slice(0, 2);
  if (names.length < 2) return context.skip("needs two installed browsers");
  const mcp = await connectMcpClient();
  try {
    const { text } = await mcp.call("run", { steps: [open("/confirmation"), { wait: { text: "Sipariş alındı" } }], browsers: names });
    for (const name of names) assert.match(text, new RegExp(`^${name}: done 2/2$`, "m"));
  } finally {
    await mcp.close();
  }
});
