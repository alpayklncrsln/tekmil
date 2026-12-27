import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";

let site: FixtureSite;
let browser: Browser;
let session: Session;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-hardening-"));
  const settings = settingsSchema.parse({ logins: { directory }, visual: { directory }, timing: { waitTimeoutMs: 3_000 } });
  [site, browser] = await Promise.all([startFixtureSite(), Browser.launch(settings)]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const open = (path: string): Step => ({ goto: site.url + path });

async function succeeds(steps: Step[], target = session): Promise<void> {
  const { status, reason } = await runTask(target, steps);
  assert.equal(status, "done", reason);
}

test("keeps logins that live in the page's database and tab storage", async () => {
  await succeeds([open("/database"), { wait: { text: "giriş yok" } }, { click: { button: "Giriş yap" } }, { wait: { text: "giren: ali 2020 sekme" } }, { login: { save: "veritabanı" } }]);
  const later = await browser.openSession();
  try {
    await succeeds([{ login: { use: "veritabanı" } }, { wait: { text: "giren: ali 2020 sekme" } }], later);
  } finally {
    await later.close();
  }
});

test("reports a crashed page at once and recovers with the next goto", async () => {
  await succeeds([open("/confirmation")]);
  const crash = (session as unknown as { target: { send: (method: string, params?: object, timeoutMs?: number) => Promise<void> } }).target.send("Page.crash", {}, 500).catch(() => {});
  const startedAt = Date.now();
  const { status, reason } = await runTask(session, [{ wait: { text: "hiç yok" } }]);
  await crash;
  assert.equal(status, "stopped");
  assert.match(reason!, /The page crashed; open it again with goto/);
  assert.ok(Date.now() - startedAt < 5_000);
  await succeeds([open("/confirmation"), { wait: { text: "Sipariş alındı" } }]);
});

test("compares pictures of pages that settle late or have changing parts", async () => {
  const compare: Step = { compare: { name: "saat", ignore: ["#clock"] } };
  await succeeds([open("/clock"), { scroll: "top" }, { wait: { text: "Saat" } }, compare]);
  await succeeds([open("/clock"), compare]);
  assert.match((await runTask(session, [open("/clock"), { compare: { name: "saat" } }])).reason!, /looks different/);
});

test("presses key combinations and is not blocked by printing", async () => {
  await succeeds([open("/shortcuts"), { press: "Control+Shift+K" }, { wait: { text: "arama açıldı KeyK" } }]);
  await succeeds([open("/shortcuts"), { click: { field: "Not" } }, { press: "Control+A" }, { press: "x" }, { expect: { field: "Not", value: "x" } }]);
  await succeeds([open("/shortcuts"), { click: { button: "Yazdır" } }, { wait: { text: "yazdırıldı" } }]);
});

test("signs in with a virtual passkey", async () => {
  const address = `${site.url.replace("127.0.0.1", "localhost")}/passkey`;
  await succeeds([{ passkey: "on" }, { goto: address }, { click: { button: "Geçiş anahtarıyla gir" } }, { wait: { text: "girildi public-key" } }]);
});

test("waits for live messages", async () => {
  await succeeds([open("/live"), { wait: { message: "soket mesajı" } }, { wait: { message: "akış mesajı" } }]);
  assert.match((await runTask(session, [open("/live"), { wait: { message: "yok", timeoutMs: 100 } }])).reason!, /Waited 100 ms/);
});

test("fakes one GraphQL operation and changes part of a real response", async () => {
  await succeeds([{ mock: { url: "*/api/graph", bodyContains: "Orders", body: "sahte" } }, open("/graph"), { wait: { text: "gerçek Users | sahte" } }]);
  await succeeds([{ mock: { url: "*/api/graph", replace: { gerçek: "değişen" } } }, open("/graph"), { wait: { text: "değişen Users | değişen Orders" } }]);
  await succeeds([open("/graph"), { wait: { text: "gerçek Users | gerçek Orders" } }]);
});

test("reaches only the allowed sites", async () => {
  const limited = await Browser.launch(settingsSchema.parse({ network: { allowedHosts: ["127.0.0.1"] } }));
  try {
    const guarded = await limited.openSession();
    const other = site.url.replace("127.0.0.1", "localhost");
    await succeeds([open("/confirmation")], guarded);
    for (const step of [{ goto: other }, { request: { url: other } }] as Step[]) {
      assert.match((await runTask(guarded, [step])).reason!, /only allow these sites: 127\.0\.0\.1/);
    }
    const before = site.requestCount("/remote");
    await runTask(guarded, [open("/frames")]);
    assert.equal(site.requestCount("/remote"), before + 1);
    assert.equal(site.requestCount("/gestures"), 0);
  } finally {
    await limited.close();
  }
});
