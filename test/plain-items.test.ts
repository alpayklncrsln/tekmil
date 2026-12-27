import assert from "node:assert/strict";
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

before(async () => {
  site = await startFixtureSite();
  browser = await Browser.launch(settingsSchema.parse({}));
});
beforeEach(async () => {
  session = await browser.openSession();
  await runTask(session, [{ goto: `${site.url}/plain-items` }]);
});
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

async function ends(steps: Step[], text: string) {
  const report = await runTask(session, [...steps, { wait: { text } }]);
  assert.equal(report.status, "done", report.reason);
  return report;
}

test("opens a hover menu whose items are plain text", async () => {
  await ends([{ hover: { element: "Raporlar ▸" } }, { click: { element: "Yıllık" } }], "sonuç: yıllık");
});

test("picks the right one of two equal cells by its row", async () => {
  await ends([{ click: { element: "215", near: "Kireç" } }], "sonuç: kireç 215");
  const { status, reason } = await runTask(session, [{ click: { element: "215" } }]);
  assert.equal(status, "stopped");
  assert.match(reason!, /more than one/);
});

test("drags a card by its text and reports the window that opens", async () => {
  const report = await runTask(session, [{ drag: { from: { element: "Merve Kaya" }, to: { element: "Cumartesi" } } }]);
  assert.equal(report.status, "done", report.reason);
  assert.match((report.notes ?? []).join(), /window is open.*Hafta sonuna yazılsın mı/);
  const answered = await ends([{ click: { button: "Evet, yaz" } }], "sonuç: yazıldı");
  assert.doesNotMatch((answered.notes ?? []).join(), /window is open/);
});

test("prefers a real option that appears late over equal text", async () => {
  await ends([{ click: { button: "Şehirler" } }, { click: { element: "Ankara" } }], "sonuç: doğru Ankara");
});

test("still waits for a control that a timer adds", async () => {
  await ends([{ click: { button: "Beklet" } }, { click: { button: "Geç gelen" } }], "sonuç: geç geldi");
});

test("never clicks plain text when a button was asked for, and gives up early", async () => {
  const startedAt = Date.now();
  const { status, candidates } = await runTask(session, [{ click: { button: "Onayla" } }]);
  assert.equal(status, "stopped");
  assert.ok(Date.now() - startedAt < 4_500, `${Date.now() - startedAt} ms`);
  assert.match((candidates ?? []).join(), /element: Onayla/);
  assert.equal((await runTask(session, [{ wait: { text: "henüz yok" } }])).status, "done");
});

test("says at once that a confirm question was refused", async () => {
  const startedAt = Date.now();
  const { reason } = await runTask(session, [{ submit: { on: { button: "Ayırt" }, result: "r" } }]);
  assert.match(reason!, /Ayırtılsın mı.*answered no/);
  assert.ok(Date.now() - startedAt < 4_000);
  await ends([{ dialog: { accept: true } }, { submit: { on: { button: "Ayırt" }, result: "r" } }], "sonuç: ayırtıldı");
});
