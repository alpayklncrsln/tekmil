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
  browser = await Browser.launch(settingsSchema.parse({ timing: { waitTimeoutMs: 3_000 }, references: { crossrefUrl: site.url } }));
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

const open = (path: string): Step => ({ goto: site.url + path });

async function succeeds(steps: Step[]): Promise<void> {
  const { status, reason } = await runTask(session, steps);
  assert.equal(status, "done", reason);
}

async function failsWith(steps: Step[], expected: RegExp): Promise<void> {
  assert.match((await runTask(session, steps)).reason ?? "", expected);
}

test("checks copying and pasting on a clipboard of its own", async () => {
  await succeeds([
    { clipboard: { set: "başlangıç" } }, open("/copy"),
    { click: { button: "Yapıştır" } }, { wait: { text: "yapıştırılan: başlangıç" } },
    { click: { button: "Kopyala" } }, { clipboard: { expect: "kod-42" } },
    { click: { button: "Eski kopyala" } }, { clipboard: { expect: "eski yöntem" } },
  ]);
  await failsWith([open("/copy"), { clipboard: { expect: "x" } }], /Give the page a clipboard first/);
});

test("keeps copied text when the page changes", async () => {
  await succeeds([{ clipboard: { set: "" } }, open("/copy"), { click: { button: "Kopyala" } }, { clipboard: { expect: "kod-42" } }, open("/copy"), { click: { button: "Yapıştır" } }, { wait: { text: "yapıştırılan: kod-42" } }]);
});

test("plays the server of a live connection", async () => {
  await succeeds([
    { socket: { url: "wss://borsa.example/*", messages: ["hoş geldin"], replies: { fiyat: "fiyat 100" } } }, open("/chat"),
    { wait: { text: "bağlandı hoş geldin" } }, { click: { button: "Sor" } }, { wait: { text: "fiyat 100" } },
  ]);
});

test("swipes and pinches on touch screens only", async () => {
  await succeeds([{ screen: "phone" }, open("/touch"), { swipe: { direction: "left" } }, { wait: { text: "sola" } }, { swipe: { direction: "right" } }, { wait: { text: "sağa" } }]);
  await succeeds([{ screen: "phone" }, open("/touch"), { pinch: { scale: 2 } }, { wait: { text: "ölçek 2.0" } }]);
  await failsWith([open("/touch"), { swipe: { direction: "left" } }], /no touch; start with/);
});

test("holds a key down for games and reads long texts whole", async () => {
  await succeeds([open("/hold"), { hold: { key: "ArrowRight", ms: 400 } }, { wait: { text: "basılı kaldı" } }]);
  const { data } = await runTask(session, [open("/hold"), { read: { name: "kısa", selector: "#long", maxLength: 500 } }, { read: { name: "uzun", selector: "#long", maxLength: 5_000 } }]);
  assert.ok(String(data!["kısa"]).length < 600);
  assert.equal(String(data!.uzun).length, 2_000);
});

test("sets checkboxes to the wanted state instead of reversing them", async () => {
  const boxes = ["Bülten", "Onay", "Bildirim"];
  const expectAll = (value: string) => boxes.map((field) => ({ expect: { field, value } }));
  await succeeds([open("/ticks"), ...boxes.map((field) => ({ tick: { field } })), ...expectAll("checked"), ...boxes.map((field) => ({ tick: { field, on: false } })), ...expectAll("unchecked")]);
  assert.match((await runTask(session, [open("/ticks"), { tick: { field: "Kilitli" } }])).reason!, /stayed unchecked/);
  assert.match((await runTask(session, [open("/ticks"), { tick: { field: "Ad" } }])).reason!, /cannot be ticked/);
});

test("finds unknown, retracted and mismatched references", async () => {
  const { status, reason, data } = await runTask(session, [{ reference: { doi: "https://doi.org/10.1234/saglam", title: "A sound study of browsers" } }]);
  assert.equal(status, "done", reason);
  assert.deepEqual(data!.reference, ["A Sound Study of Browsers", "Kaya", "Journal of Tests, 2024", "https://doi.org/10.1234/saglam"]);
  await failsWith([{ reference: { doi: "10.1234/geri" } }], /has a retraction notice: https:\/\/doi\.org\/10\.1234\/notice/);
  await failsWith([{ reference: { doi: "10.1234/saglam", title: "Cooking with olive oil" } }], /belongs to another work: "A Sound Study of Browsers"/);
  await failsWith([{ reference: { doi: "10.1234/yok" } }], /Crossref does not know 10\.1234\/yok/);
  await failsWith([{ reference: { doi: "merhaba" } }], /is not a DOI/);
});
