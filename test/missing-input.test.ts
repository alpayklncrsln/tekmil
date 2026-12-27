import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { describeStep } from "../src/timeline/step-label.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";

let site: FixtureSite;
let browser: Browser;
let session: Session;

before(async () => {
  [site, browser] = await Promise.all([startFixtureSite(), Browser.launch(settingsSchema.parse({}))]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

const openForm = (): Step => ({ goto: `${site.url}/form` });
const send: Step = { click: { button: "Gönder" } };
const thanks: Step = { wait: { text: "Teşekkürler" } };

test("types the text given from the start", async () => {
  const { status, view } = await runTask(session, [openForm(), { type: { field: "Ad", text: "Ali" } }, { type: { field: "Mesaj", text: "bla bla" } }, send, thanks], true);
  assert.equal(status, "done");
  assert.match(view!, /"message":"bla bla"/);
});

test("stops at a field without a value and continues once it is given", async () => {
  for (const type of [{ field: "Ad" }, { field: "Ad", text: "" }]) {
    const { status, progress, reason, view } = await runTask(session, [openForm(), { type }, send, thanks]);
    assert.deepEqual([status, progress, reason], ["input", "1/4", 'Step 2: needs a value: "Ad"']);
    assert.match(view!, /\[field: Ad \*?\]/);
  }
  const rest = await runTask(session, [{ type: { field: "Ad", text: "Ayşe" } }, send, thanks]);
  assert.equal(rest.status, "done", rest.reason);
});

test("stops when a form is sent with an empty required field", async () => {
  const { status, reason } = await runTask(session, [openForm(), { type: { field: "E-posta", text: "a@b.c" } }, send, thanks]);
  assert.equal(status, "input");
  assert.match(reason!, /^Step 3: needs a value: "Ad/);
});

test("still allows clearing a field and trying an empty value on purpose", async () => {
  assert.equal((await runTask(session, [openForm(), { type: { field: "Ad", text: "Ali" } }, { type: { field: "Ad", clear: true } }])).status, "done");
  const { attempts } = await runTask(session, [{ repeat: { values: ["", "Ali"], steps: [openForm() as never, { type: { field: "Ad", text: "{{value}}" } }, send as never, { wait: { text: "Teşekkürler", timeoutMs: 600 } }] } }]);
  assert.deepEqual([attempts![0].passed, attempts![0].failed![0].attempt], [1, 1]);
});

test("shows what is typed, except in secret fields", () => {
  assert.equal(describeStep({ type: { field: "Not", text: "bla bla" } }, "tr"), "“Not” alanına “bla bla” yaz");
  assert.equal(describeStep({ type: { field: "Şifre", text: "gizli" } }, "tr"), "“Şifre” alanını doldur");
  assert.equal(describeStep({ type: { field: "Ad" } }, "tr"), "“Ad” alanını doldur");
});

test("fills a password field like any other, without showing the password", async () => {
  const steps: Step[] = [{ goto: `${site.url}/tricky` }, { type: { field: "Parola", text: "yeni-parola" } }];
  const report = await runTask(session, steps, true);
  assert.equal(report.status, "done", report.reason);
  assert.equal(await session["evaluate"]("document.querySelector('input[type=password]').value"), "yeni-parola");
  assert.ok(!JSON.stringify(report).includes("yeni-parola"));
});
