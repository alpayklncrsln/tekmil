import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { stepSchema, type Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";

let site: FixtureSite;
let browser: Browser;
let session: Session;

before(async () => {
  [site, browser] = await Promise.all([startFixtureSite(), Browser.launch(settingsSchema.parse({ timing: { waitTimeoutMs: 400 } }))]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

const open = (path: string): Step => ({ goto: site.url + path });

test("does optional steps only when their sign shows up", async () => {
  const optional = (button: string): Step => ({ when: { element: { button }, timeoutMs: 300, steps: [{ click: { button } }] } });
  const { status, notes, data } = await runTask(session, [open("/remote"), optional("Say"), optional("Çerezleri kabul et"), { read: { name: "clicks", selector: "#clicks" } }]);
  assert.equal(status, "done");
  assert.match(String(data!.clicks), /^tık 1/);
  assert.deepEqual(notes, ['Skipped the steps for {"button":"Çerezleri kabul et"}, which did not show up']);
});

test("reports a failure inside optional steps", async () => {
  const { status, reason } = await runTask(session, [open("/remote"), { when: { element: { button: "Say" }, steps: [{ wait: { text: "yok", timeoutMs: 50 } }] } }]);
  assert.equal(status, "stopped");
  assert.match(reason!, /^Step 2: Step 1: Waited 50 ms/);
});

test("checks absence, field values and counts", async () => {
  const check = async (expect: object) => (await runTask(session, [{ expect } as Step])).reason;
  await runTask(session, [open("/form"), { type: { field: "E-posta", text: "a@b.c" } }, { select: { field: "Konu", option: "İade" } }]);
  assert.equal(await check({ absent: "Teşekkürler" }), undefined);
  assert.match((await check({ absent: "İletişim formu" }))!, /should not be on the page/);
  assert.equal(await check({ field: "E-posta", value: "a@b.c" }), undefined);
  assert.equal(await check({ field: "Konu", value: "İade" }), undefined);
  assert.match((await check({ field: "E-posta", value: "x" }))!, /does not contain the expected value/);
  assert.equal(await check({ selector: "form label", count: 5 }), undefined);
  assert.match((await check({ selector: "form label", count: 2 }))!, /Expected 2 of form label, found 5/);
  assert.equal(stepSchema.safeParse({ expect: { field: "Ad" } }).success, false);
});
