import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { sleep } from "../src/shared/time.js";
import { RunControl } from "../src/tasks/run-control.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startPageServer } from "./support/page-server.js";

const paid = `onclick="document.getElementById('sonuc').textContent = 'ödendi'"`;
const summary = "<table><tr><td>Mavi defter</td><td>45 TL</td></tr><tr><td>Kargo</td><td>30 TL</td></tr></table><p>Ödenecek toplam</p><p>75 TL</p>";
const PAGES = {
  "/odeme": `<h1>Ödeme</h1>${summary}<button type="button" ${paid}>Ödemeyi tamamla</button><p id="sonuc"></p>`,
  "/odeme-formu": `<h1>Ödeme</h1>${summary}<form onsubmit="event.preventDefault();document.getElementById('sonuc').textContent = 'ödendi'"><label>Kart numarası <input autocomplete="cc-number"></label><button>Satın al</button></form><p id="sonuc"></p>`,
  "/tutarsiz": `<h1>Son adım</h1><button type="button" ${paid}>Place order</button><p id="sonuc"></p>`,
  "/urun": `<h1>Mavi defter</h1><p>45 TL</p><button type="button" onclick="document.getElementById('sonuc').textContent = 'sepette'">Satın al</button><p id="sonuc"></p>`,
  "/kaygan": `<h1>Ödeme</h1><p>Toplam <span id="t">75 TL</span></p><button type="button" ${paid}>Ödemeyi tamamla</button><p id="sonuc"></p>`,
};

let site: Awaited<ReturnType<typeof startPageServer>>;
let browser: Browser;
let session: Session;

before(async () => {
  site = await startPageServer(PAGES);
  browser = await Browser.launch(settingsSchema.parse({}));
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

const evaluate = (code: string): Promise<unknown> => session["evaluate"](code);
const readResult: Step = { read: { name: "sonuc", selector: "#sonuc" } };

function start(steps: Step[], opened = session) {
  const settings = settingsSchema.parse({});
  const control = new RunControl(steps.length, { ...settings.control, viewerTimeoutMs: 3_000, watchedStepDelayMs: 0 });
  const viewer = setInterval(() => control.noteViewer(), 100);
  const report = runTask(opened, steps, undefined, control).finally(() => clearInterval(viewer));
  const nextQuestion = async (known?: string) => {
    const deadline = Date.now() + 15_000;
    while (!control.progress.question || control.progress.question.text === known) {
      assert.ok(Date.now() < deadline && control.progress.phase !== "finished", "nothing was asked");
      await sleep(20);
    }
    return control.progress.question.text;
  };
  return { control, report, nextQuestion };
}

test("shows what will be paid and pays only after the user approves", async () => {
  const { control, report, nextQuestion } = start([{ goto: `${site.url}/odeme` }, { click: { button: "Ödemeyi tamamla" } }, readResult]);
  const question = await nextQuestion();
  assert.match(question, /"Ödemeyi tamamla"/);
  assert.match(question, /^• Ödenecek toplam 75 TL$/m, question);
  assert.match(question, /Mavi defter.*45 TL/);
  assert.match(question, /127\.0\.0\.1/);
  assert.equal(await evaluate("document.getElementById('sonuc').textContent"), "");
  control.apply({ action: "answer", text: "" });
  const { status, data } = await report;
  assert.deepEqual([status, data], ["done", { sonuc: "ödendi" }]);
});

test("pays nothing when the user refuses or nobody is watching", async () => {
  const refused = start([{ goto: `${site.url}/odeme` }, { click: { button: "Ödemeyi tamamla" } }]);
  await refused.nextQuestion();
  refused.control.apply({ action: "stop" });
  assert.equal((await refused.report).status, "stopped");
  assert.equal(await evaluate("document.getElementById('sonuc').textContent"), "");
  const steps: Step[] = [{ goto: `${site.url}/tutarsiz` }, { click: { button: "Place order" } }];
  const alone = await runTask(session, steps, undefined, new RunControl(steps.length, { ...settingsSchema.parse({}).control, viewerTimeoutMs: 0 }));
  assert.match(alone.reason!, /Needs the user/);
  assert.equal(await evaluate("document.getElementById('sonuc').textContent"), "");
});

test("asks as well when Enter or the mouse step sends the payment", async () => {
  for (const send of [{ press: "Enter" }, { mouse: { on: { button: "Satın al" } } }, { submit: { on: { button: "Satın al" }, result: "cevap" } }] as Step[]) {
    const { control, report, nextQuestion } = start([{ goto: `${site.url}/odeme-formu` }, { type: { field: "Kart numarası", text: "4242" } }, send, readResult]);
    assert.match(await nextQuestion(), /"Satın al"/);
    control.apply({ action: "answer", text: "" });
    assert.equal((await report).data?.sonuc, "ödendi", JSON.stringify(send));
  }
});

test("asks again when the amount changes while the user decides", async () => {
  const { control, report, nextQuestion } = start([{ goto: `${site.url}/kaygan` }, { click: { button: "Ödemeyi tamamla" } }, readResult]);
  const first = await nextQuestion();
  await evaluate("document.getElementById('t').textContent = '750 TL'");
  control.apply({ action: "answer", text: "" });
  assert.match(await nextQuestion(first), /750 TL/);
  control.apply({ action: "answer", text: "" });
  assert.equal((await report).data?.sonuc, "ödendi");
});

test("does not ask for a buy button that only fills the basket, or when the setting is off", async () => {
  const basket = await start([{ goto: `${site.url}/urun` }, { click: { button: "Satın al" } }, readResult]).report;
  assert.deepEqual([basket.status, basket.data], ["done", { sonuc: "sepette" }]);
  const free = await browser.openSession(settingsSchema.parse({ behavior: { confirmPayments: false } }));
  try {
    assert.equal((await start([{ goto: `${site.url}/odeme` }, { click: { button: "Ödemeyi tamamla" } }, readResult], free).report).data?.sonuc, "ödendi");
  } finally {
    await free.close();
  }
});
