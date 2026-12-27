import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { describeTotals } from "../src/tasks/column-totals.js";
import { summarizeErrors } from "../src/tasks/diagnostics.js";
import { omitRepeated } from "../src/tasks/page-view.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startHardSite, type HardSite } from "./support/hard-site.js";

let site: HardSite;
let browser: Browser;
let session: Session;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-efficiency-"));
  [site, browser] = await Promise.all([startHardSite(), Browser.launch(settingsSchema.parse({ data: { directory } }))]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const open = (path: string) => ({ goto: site.url + path });
const close = { click: { button: "Kapat", near: "Işıl Ünal" } };
const row = { read: { name: "row", selector: "tr:nth-child(4)" } };

async function succeeds(steps: Step[]) {
  const report = await runTask(session, steps);
  assert.equal(report.status, "done", `${report.reason}\n${report.view ?? ""}`.slice(0, 1_000));
  return report;
}

test("dismisses a question of the site, says how to accept it, and accepts only the next one when told", async () => {
  const refused = await succeeds([open("/staff"), close, row]);
  assert.match(String(refused.data!.row), /etkin/);
  assert.match(refused.notes!.join(), /"dialog":\{"accept":true\}/);
  const accepted = await succeeds([{ dialog: { accept: true } }, close, row]);
  assert.match(String(accepted.data!.row), /kapalı/);
  const next = await succeeds([{ click: { button: "Kapat", near: "Can Öz" } }]);
  assert.match(next.notes!.join(), /dismissed/);
});

test("finishes the three-page form in one run with a local date and a custom list", async () => {
  await succeeds([open("/wizard"), { frame: "Form" }, { type: { field: "Telefon", text: "5321234567" } }, { type: { field: "Doğum tarihi", text: "17.05.1990" } }, { click: { button: "İleri" } },
    { select: { field: "Şehir", option: "Iğdır" } }, { click: { button: "İleri" } }, { tick: { field: "Koşulları kabul ediyorum" } }, { click: { button: "Bitir" } }, { wait: { text: "1990-05-17 Iğdır" } }]);
});

test("follows a list by example although the example leaves the page, and adds the prices up", async () => {
  const { data } = await succeeds([open("/virtual"), { collect: { name: "sanal", like: "Kayıt 2", next: "scroll" } }]);
  assert.match(data!.sanal[0], /^500 rows/);
  assert.match(String(data!.sanal), /totals: prices 27120 TL/);
});

test("gets to know several pages in one run", async () => {
  const { data } = await succeeds([open("/checkout"), { read: { name: "ödeme" } }, open("/optimistic"), { wait: { stableMs: 300 } }, { read: { name: "ayarlar" } }]);
  assert.match(String(data!["ödeme"]), /\[button: Bankaya git\]/);
  assert.match(String(data!.ayarlar), /\[field: Takma ad\]/);
});

test("does not send the same lines of a page twice", async () => {
  const first = await runTask(session, [open("/staff")], true);
  const second = await runTask(session, [{ dialog: { accept: true } }, close], true);
  assert.ok(second.view!.length < first.view!.length / 4, second.view);
  assert.match(second.view!, /Işıl Ünal \| kapalı/);
  assert.equal((await runTask(session, [open("/staff")], true)).view, first.view);
});

test("gives up repeating when the open page no longer fits", async () => {
  const report = await runTask(session, [open("/entry"), { repeat: { values: ["Ada", "Bora", "Cem", "Derya"], steps: [{ type: { field: "Ad", text: "{{value}}" } }, { click: { button: "Kaydet" } }, { wait: { text: "Kaydedildi" } }] } }]);
  assert.match(report.reason!, /stopped after attempt 3 .* start the steps with goto/);
});

test("tries every value although several checks fail in a row", async () => {
  const report = await runTask(session, [open("/staff"), { repeat: { values: ["yok1", "yok2", "yok3", "Işıl Ünal"], steps: [{ wait: { text: "{{value}}", timeoutMs: 50 } }] } }]);
  assert.match(report.reason!, /3 of 4 attempts failed$/);
  assert.equal(report.attempts![0].passed, 1);
});

test("works on a page whose last file never arrives", async () => {
  const startedAt = Date.now();
  await succeeds([open("/heavy"), { click: { button: "Bas" } }, { wait: { text: "Basıldı" } }, open("/plain"), { wait: { url: "/plain" } }]);
  assert.ok(Date.now() - startedAt < 4_000, `${Date.now() - startedAt} ms`);
});

test("answers a question about a list without sending the list", async () => {
  const { data } = await succeeds([open("/virtual"), { collect: { name: "sanal", rows: ".row", columns: { ad: "b", fiyat: "i" }, next: "scroll", maxPages: 200, where: { ad: "kayıt 1" }, sort: "-fiyat", sample: 1 } }]);
  assert.match(data!.sanal[0], /^111 of 500 rows/);
  assert.equal(data!.sanal.length, 4);
  assert.match(data!.sanal[3], /99 TL|9\d TL/);
  const { status, candidates } = await runTask(session, [open("/virtual"), { collect: { name: "yok", rows: ".row", columns: { ad: "b" }, sort: "-tutar" } }]);
  assert.deepEqual([status, candidates], ["stopped", ["ad"]]);
});

test("returns only what a script computes, and says when it gives nothing", async () => {
  const { data } = await succeeds([open("/staff"), { script: { name: "adet", code: "return document.querySelectorAll('tr').length" } }]);
  assert.equal(data!.adet, "41");
  assert.match((await runTask(session, [{ script: { name: "boş", code: "1 + 1" } }])).reason!, /returned nothing/);
  assert.match((await runTask(session, [{ script: { name: "hata", code: "return yokBoyle.x" } }])).reason!, /yokBoyle is not defined/);
});

test("never lets a script change the page", async () => {
  await succeeds([open("/staff")]);
  const before = await session.runScript("return document.documentElement.outerHTML");
  const attempts = [
    "document.body.innerHTML = ''; return 1",
    "document.querySelector('button').setAttribute('role', 'link'); return 1",
    "document.querySelector('button').click(); return 1",
    "document.querySelector('button').textContent = 'x'; return 1",
    "window.changed = 1; return 1",
    "document.title = 'x'; return 1",
    "localStorage.setItem('a', 'b'); return 1",
    "document.cookie = 'a=b'; return 1",
    "fetch('/staff'); return 1",
    "location.href = '/plain'; return 1",
    "setTimeout(() => document.body.remove(), 0); return 1",
    "Promise.resolve().then(() => document.body.remove()); return 1",
    "(async () => { await 0; document.body.remove(); })(); return 1",
    "return { get x() { document.body.remove(); return 1; } }",
    "eval('document.body.remove()'); return 1",
  ];
  const accepted: string[] = [];
  for (const code of attempts) {
    const refused = await session.runScript(code).then(() => false, (error: Error) => /can only read/.test(error.message));
    if (!refused) accepted.push(code);
  }
  await session.runScript("return { then() { document.body.remove(); }, toJSON() { document.body.remove(); } }");
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(await session.runScript("return document.documentElement.outerHTML"), before);
  assert.deepEqual(accepted, []);
});

test("still computes answers from the page as it is", async () => {
  const { data } = await succeeds([open("/staff"), { script: { name: "özet", code: "const rows = [...document.querySelectorAll('tr')].map((row) => ({ text: row.innerText.replace(/\\s+/g, ' ').trim(), top: row.getBoundingClientRect().top })); rows.sort((a, b) => b.top - a.top); const found = new Map(); for (const { text } of rows) found.set(text, (found.get(text) ?? 0) + 1); return { count: rows.length, first: rows.at(-1).text.slice(0, 5), kinds: found.size, color: getComputedStyle(document.body).display, json: JSON.stringify([1]) }" } }]);
  assert.equal(JSON.parse(data!["özet"] as string).count, 41);
});

test("reaches controls without a name, and equal links to one page", async () => {
  const { view } = await runTask(session, [open("/plain")], true);
  assert.match(view!, /\[links: Konu 0 \| Konu 1 \|/);
  assert.match(view!, /\[field: unnamed = "Seçin"/);
  const { data, url } = await succeeds([{ select: { field: "unnamed", nth: 1, option: "Seçenek 2" } }, { read: { name: "seçilen", selector: "select option:checked" } }, { tick: { field: "birinci" } }, { expect: { selector: "input:checked", count: 2 } }, { click: { link: "Mavi araç" } }]);
  assert.equal(data!["seçilen"], "Seçenek 2");
  assert.match(url, /\/split$/);
});

test("finds a frame inside a frame by its own name", async () => {
  await succeeds([open("/nested"), { frame: "Derin" }, { click: { button: "Derin düğme" } }, { wait: { text: "Derinde basıldı" } }]);
});

test("acts on something that has no name at all", async () => {
  await succeeds([open("/plain"), { click: { selector: "article img" } }, { wait: { url: "/split" } }]);
  const { reason } = await runTask(session, [{ click: { selector: ".card" } }]);
  assert.match(reason!, /matches more than one element/);
});

test("omits only the lines that stay in place", () => {
  const menu = "[link: Ana sayfa] [link: Ürünler] [link: Kampanyalar] [link: Hakkımızda] [link: İletişim]";
  assert.equal(omitRepeated(`${menu}\nbir\nson`, `${menu}\niki\nson`), "… (first 1 lines as in the last view)\niki\n… (last 1 lines as in the last view)");
  assert.equal(omitRepeated(undefined, menu), menu);
  assert.equal(omitRepeated("a\nb", "a\nc"), "a\nc");
});

test("adds up only what can be read in one way", () => {
  const total = (...cells: string[]) => describeTotals(cells.map((tutar) => ({ tutar }))).join();
  assert.equal(total("1.475.000 TL", "990.000 TL"), "totals: tutar 2465000 TL");
  assert.equal(total("1.239,50 TL", "0,50 TL"), "totals: tutar 1240 TL");
  assert.equal(total("$1,200", "$10.25"), "totals: tutar 1210.25 $");
  for (const cells of [["43,125 TL", "44 TL"], ["1.475", "2"], ["10 TL", "10 USD"], ["Ada", "3"], ["10 TL | 8 TL", "5 TL"]]) assert.equal(total(...cells), "", cells.join());
});

test("mentions unreachable outside addresses in one line and keeps the site's own errors", () => {
  const entry = (text: string) => ({ text, count: 1, details: text, step: 0 });
  const lines = summarizeErrors([entry("GET https://ads.example.net/a failed: net::ERR_FAILED"), entry("GET /api failed: net::ERR_FAILED"), entry("GET https://api.shop.com/x failed: net::ERR_FAILED"), entry("GET http://127.0.0.1:9000/x failed: net::ERR_FAILED")], new Set(), "https://www.shop.com/");
  assert.deepEqual(lines, ["#2 step 1: GET /api failed: net::ERR_FAILED", "#3 step 1: GET https://api.shop.com/x failed: net::ERR_FAILED", "other sites that could not be reached: #1 ads.example.net, #4 127.0.0.1:9000"]);
});

test("waits for content that says it is loading", async () => {
  const { data } = await succeeds([open("/shelf"), { read: { name: "page" } }]);
  assert.match(data!.page as string, /Eser 0/);
  assert.doesNotMatch(data!.page as string, /Yükleniyor/);
});

test("turns labelled text into columns and answers from them", async () => {
  const startedAt = Date.now();
  const { data } = await succeeds([open("/shelf"), { collect: { name: "shelf", like: "Eser 0", next: { button: "Sonraki" }, where: { "Tür": "bilim", "Yıl": ">=2000" } } }]);
  const [count, , first] = data!.shelf as string[];
  assert.match(count, /^5 of 40 rows from 4 pages/);
  assert.match([first, (data!.shelf as string[])[3]].join(), /"Kitap":"Eser 20","Tür":"Bilim","Yıl":"2000"/);
  assert.doesNotMatch((data!.shelf as string[]).join(), /null/);
  assert.ok(Date.now() - startedAt < 8_000, "waited between pages that ask the server nothing");
});

test("shows the limits of a slider under the text before it", async () => {
  const report = await runTask(session, [open("/shelf"), { type: { field: "Miktar", text: "1250" } }, { read: { name: "amount", selector: "#amount" } }], true);
  assert.equal(report.status, "done", report.reason);
  assert.equal(report.data!.amount, "1250 g");
  assert.match(report.view!, /\[field: Miktar = "1250"; slider from 250 to 2000, step 250\]/);
});

test("waits for the answer to a click and reports only what is new", async () => {
  const { data } = await succeeds([open("/order"), { submit: { on: { button: "Gönder" }, result: "sent" } }, open("/order"), { submit: { on: { button: "Hesapla" }, result: "sum" } }]);
  assert.match(data!.sent as string, /Kayıt no: 7731/);
  assert.doesNotMatch(data!.sent as string, /Uzun açıklama/);
  assert.equal(data!.sum, "Adet: 6 Toplam: 42");
});

test("does not take a page for finished while an answer is on its way", async () => {
  const { data } = await succeeds([open("/order"), { click: { button: "Gönder" } }, { wait: { stableMs: 300 } }, { read: { name: "answer", selector: "#answer" } }]);
  assert.equal(data!.answer, "Kayıt no: 7731");
});

test("says so when a click changes nothing", async () => {
  const settings = settingsSchema.parse({ data: { directory }, timing: { waitTimeoutMs: 1_000 } });
  const other = await Browser.launch(settings);
  try {
    const report = await runTask(await other.openSession(), [open("/order"), { submit: { on: { button: "Boş" }, result: "answer" } }]);
    assert.match(report.reason!, /did not change within 1000 ms/);
  } finally {
    await other.close();
  }
});
