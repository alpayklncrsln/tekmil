import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { parseCsv } from "../src/shared/csv.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startHardSite, type HardSite } from "./support/hard-site.js";

let site: HardSite;
let browser: Browser;
let session: Session;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-scenarios-"));
  const settings = settingsSchema.parse({ behavior: { confirmDialogs: "accept" }, files: { uploadDirectory: directory }, data: { directory: join(directory, "data") } });
  [site, browser] = await Promise.all([startHardSite(), Browser.launch(settings)]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const open = (path: string) => ({ goto: site.url + path });

async function succeeds(steps: Step[]) {
  const report = await runTask(session, steps);
  assert.equal(report.status, "done", `${report.reason}\n${report.candidates?.join("\n") ?? ""}\n${report.view ?? ""}`.slice(0, 1_500));
  return report;
}

test("buys from a shop that redraws itself all the time and is covered by a late banner", async () => {
  await succeeds([open("/shop"), { when: { element: { button: "Reddet" }, timeoutMs: 5_000, steps: [{ click: { button: "Reddet" } }] } }]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const { notes = [], ...report } = await runTask(session, [{ click: { button: "Defter ekle" } }, { wait: { text: "Defter eklendi", timeoutMs: 1_000 } }]);
    if (report.status === "done") return;
    assert.match(notes.join(), /may not have counted/);
    assert.match(report.view!, /Sepet: boş/);
  }
  assert.fail("The click never counted");
});

test("acts on one person's row among forty equal buttons", async () => {
  await succeeds([open("/staff"), { click: { button: "Kapat", near: "Işıl Ünal" } }]);
  const { data } = await succeeds([{ read: { name: "satır", selector: "tr:nth-child(4)" } }, { read: { name: "tablo", selector: "table", maxLength: 5_000 } }]);
  assert.match(String(data!["satır"]), /Işıl Ünal\s+kapalı/);
  assert.equal(String(data!.tablo).match(/kapalı/g)!.length, 1);
});

test("collects a list of 500 whose rows leave the page while scrolling", async () => {
  const { data } = await succeeds([open("/virtual"), { collect: { name: "sanal", rows: ".row", columns: { ad: "b", fiyat: "i" }, next: "scroll", key: "ad", maxPages: 200, waitMs: 0 } }]);
  assert.match(String(data!.sanal), /^500 rows/);
});

test("finishes a three-page form inside a frame with a masked phone and a custom list", async () => {
  await succeeds([open("/wizard"), { frame: "Form" }, { type: { field: "Telefon", text: "5321234567" } }, { type: { field: "Doğum tarihi", text: "1990-05-17" } }, { click: { button: "İleri" } },
    { click: { field: "Şehir" } }, { click: { element: "Iğdır" } }, { click: { button: "İleri" } }, { tick: { field: "Koşulları kabul ediyorum" } }, { click: { button: "Bitir" } }, { wait: { text: "Tamamlandı (532) 123 4567 1990-05-17 Iğdır" } }]);
});

test("enters thirty rows on a server that sometimes fails, then only the failed ones, without doubles", async () => {
  const names = Array.from({ length: 30 }, (_unused, index) => `Müşteri ${index + 1}`);
  await writeFile(join(directory, "kayitlar.csv"), `Ad;Tutar\n${names.map((name, index) => `${name};${index * 10},50`).join("\n")}`);
  const enter = (only?: number[]): Step[] => [{ repeat: { from: "kayitlar.csv", only, steps: [open("/entry"), { type: { field: "Ad", text: "{{Ad}}" } }, { type: { field: "Tutar", text: "{{Tutar}}" } }, { click: { button: "Kaydet" } }, { wait: { text: "Kaydedildi", timeoutMs: 1_500 } }, { read: { name: "no", selector: "#number" } }] } }];
  let [attempt] = (await runTask(session, enter())).attempts!;
  assert.equal(attempt.passed, 26);
  const results = parseCsv(await readFile(attempt.results!, "utf8"));
  const failed = results.filter((row) => row["tekmil result"] !== "done").map((row) => Number(row["tekmil row"]));
  assert.equal(failed.length, 4);
  [attempt] = (await runTask(session, enter(failed))).attempts!;
  assert.equal(attempt.passed + (attempt.failed?.length ?? 0), 4);
  assert.equal(new Set(site.saved).size, site.saved.length);
});

test("is not fooled by a saved message that is taken back", async () => {
  const { status } = await runTask(session, [open("/optimistic"), { type: { field: "Takma ad", text: "ali" } }, { click: { button: "Kaydet" } }, { wait: { text: "Kaydedildi", stableMs: 1_000, timeoutMs: 3_000 } }]);
  assert.equal(status, "stopped");
});

test("pays in the bank's own window and comes back", async () => {
  await succeeds([open("/checkout"), { click: { button: "Bankaya git" } }, { type: { field: "Onay kodu", text: "4821" } }, { click: { button: "Onayla" } }, { wait: { text: "Ödeme onaylandı: 4821" } }]);
});

test("works on a page of 18,000 elements without flooding the agent", async () => {
  const startedAt = Date.now();
  const report = await succeeds([open("/huge"), { read: { name: "sır", text: "sır:" } }, { click: { button: "Son düğme" } }, { wait: { text: "Bulundu" } }]);
  assert.match(String(report.data!["sır"]), /7431/);
  assert.ok(JSON.stringify(report).length < 3_000, `${JSON.stringify(report).length} characters`);
  assert.ok(Date.now() - startedAt < 20_000, `${Date.now() - startedAt} ms`);
});

test("catches a button that moves", async () => {
  await succeeds([open("/live"), { click: { button: "Yakala" } }, { wait: { text: "Yakalandı" } }]);
});

test("says so when the sign-in ends in the middle of the job", async () => {
  const report = await runTask(session, [open("/login"), { type: { field: "Kullanıcı", text: "ali" } }, { type: { field: "Parola", text: "doğru" } }, { click: { button: "Giriş yap" } }, { wait: { text: "Görüntüleme 1" } }, { click: { link: "Yenile" } }, { wait: { text: "Görüntüleme 2" } }, { click: { link: "Yenile" } }, { click: { link: "Yenile" } }]);
  assert.equal(report.status, "stopped");
  assert.match(report.url, /\/login$/);
  assert.match(report.view!, /Giriş yap/);
});

test("reaches a button two frames deep on another site", async () => {
  await succeeds([open("/nested"), { frame: "Dış" }, { frame: "Derin" }, { click: { button: "Derin düğme" } }, { wait: { text: "Derinde basıldı" } }]);
});

test("runs five hard jobs at the same time without mixing them up", async () => {
  const sessions = await Promise.all(Array.from({ length: 5 }, () => browser.openSession()));
  try {
    const reports = await Promise.all(sessions.map((own, index) => runTask(own, [open("/checkout"), { click: { button: "Bankaya git" } }, { type: { field: "Onay kodu", text: `kod-${index}` } }, { click: { button: "Onayla" } }, { wait: { text: `Ödeme onaylandı: kod-${index}` } }])));
    assert.deepEqual(reports.map(({ status }) => status), Array(5).fill("done"), reports.map(({ reason }) => reason).join("\n"));
  } finally {
    await Promise.all(sessions.map((own) => own.close()));
  }
});

test("goes back to the first page when a window is still open at the next address", async () => {
  await succeeds([open("/checkout"), { click: { button: "Bankaya git" } }, { wait: { text: "Banka" } }, open("/staff"), { wait: { text: "Personel" } }]);
});

test("stops at once where a site refuses automated visits, but not at an ordinary refusal", async () => {
  const report = await runTask(session, [open("/wall"), { click: { button: "Devam" } }]);
  assert.deepEqual([report.status, report.progress], ["stopped", "0/2"]);
  assert.match(report.reason!, /Step 1: The site refuses automated visits \(HTTP 403\)/);
  assert.ok(JSON.stringify(report).length < 900);
  await succeeds([open("/forbidden"), { wait: { text: "yalnızca yöneticiler" } }]);
});

test("collects a list that a box splits in two", async () => {
  const { data } = await succeeds([open("/split"), { collect: { name: "bolunmus", like: "Araç 2" } }]);
  assert.match(String(data!.bolunmus), /^5 rows/);
});
