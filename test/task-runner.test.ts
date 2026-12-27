import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask, viewPage } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";

let site: FixtureSite;
let browser: Browser;
let session: Session;

before(async () => {
  site = await startFixtureSite();
  browser = await Browser.launch(settingsSchema.parse({ timing: { elementTimeoutMs: 1_500 } }));
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

const runOnTrickyPage = (...steps: Step[]) => runTask(session, [{ goto: `${site.url}/tricky` }, ...steps]);

test("fills a form in a single task", async () => {
  const report = await runTask(session, [
    { goto: `${site.url}/form` },
    { type: { field: "Ad", text: "Işıl Çağ" } },
    { type: { field: "Mesaj", text: "iki\nsatır" } },
    { select: { field: "Konu", option: "İade" } },
    { click: { field: "Onaylıyorum" } },
    { click: { button: "gönder" } },
    { wait: { text: "Teşekkürler" } },
    { read: { name: "submitted", selector: "#submitted" } },
  ]);
  assert.equal(report.status, "done", report.reason);
  assert.equal(report.progress, "8/8");
  const { message, ...values } = JSON.parse(report.data!.submitted as string);
  assert.deepEqual(values, { name: "Işıl Çağ", email: "", topic: "return", consent: "on" });
  assert.match(message, /^iki\r?\nsatır$/);
  assert.equal(report.changes, undefined);
  assert.equal(report.view, undefined);
});

test("lists what the last action changed when the job does not end with an answer", async () => {
  const report = await runTask(session, [{ goto: `${site.url}/form` }, { type: { field: "Ad", text: "Ali" } }, { type: { field: "Mesaj", text: "x" } }, { select: { field: "Konu", option: "İade" } }, { tick: { field: "Onaylıyorum" } }, { click: { button: "gönder" } }, { wait: { text: "Teşekkürler" } }]);
  assert.ok(report.changes?.includes("Teşekkürler"), JSON.stringify(report));
});

test("moves across pages and reads data", async () => {
  const report = await runTask(session, [
    { goto: `${site.url}/list` },
    { click: { link: "Kırmızı defter 5" } },
    { type: { field: "Adet", text: "3" } },
    { click: { button: "Sepete ekle" } },
    { read: { name: "total", text: "Toplam" } },
    { click: { link: "Siparişi tamamla" } },
    { wait: { url: "/confirmation" } },
    { read: { name: "order", section: "Sipariş alındı" } },
  ]);
  assert.equal(report.status, "done", report.reason);
  assert.deepEqual(report.data, { total: "Toplam: 180 TL", order: "Sipariş no: 1042" });
});

test("stops on ambiguity and offers candidates", async () => {
  const report = await runOnTrickyPage({ click: { button: "Sil" } });
  assert.equal(report.status, "stopped");
  assert.equal(report.progress, "1/2");
  assert.match(report.reason!, /more than one/);
  assert.equal(report.candidates!.length, 2);
  assert.match(report.candidates![1], /Ayşe/);
  assert.doesNotMatch(report.view!, /silindi/);
});

test("selects among duplicates with nth", async () => {
  const report = await runOnTrickyPage({ click: { button: "Sil", nth: 2 } }, { wait: { text: "Ayşe silindi" } });
  assert.equal(report.status, "done", report.reason);
});

test("suggests but does not click a partial name match", async () => {
  const report = await runOnTrickyPage({ click: { link: "Silinen" } });
  assert.equal(report.status, "stopped");
  assert.match(report.reason!, /not found/);
  assert.match(report.candidates![0], /Silinenler/);
});

test("does not click a disabled button", async () => {
  const report = await runOnTrickyPage({ click: { button: "Kapalı" } });
  assert.match(report.reason!, /disabled/);
});

test("does not click a covered button", async () => {
  const report = await runOnTrickyPage({ click: { button: "Örtülü" } });
  assert.match(report.reason!, /covered/);
  assert.match(report.candidates![0], /Perde/);
});

test("waits for a late element and matches Turkish letter case", async () => {
  const report = await runOnTrickyPage(
    { click: { button: "Geç" } },
    { click: { button: "giriş" } },
    { wait: { text: "girildi" } },
  );
  assert.equal(report.status, "done", report.reason);
});

test("closes dialogs and dismisses confirmations", async () => {
  const report = await runOnTrickyPage(
    { click: { button: "Uyar" } },
    { click: { button: "Sor" } },
    { wait: { text: "hayır" } },
  );
  assert.equal(report.status, "done", report.reason);
  assert.equal(report.notes!.length, 2);
  assert.match(report.notes![1], /dismissed/);
});

test("hides secrets and marks unreadable content in the view", async () => {
  await runOnTrickyPage();
  const { view, title } = await viewPage(session);
  assert.equal(title, "Zor");
  assert.doesNotMatch(view!, /cok-gizli|Gizli metin/);
  assert.match(view!, /Parola = \(hidden\)/);
  assert.match(view!, /\[canvas: content not readable\]/);
  assert.match(view!, /\[button: Kapalı \(disabled\)\]/);
  assert.match(view!, /Gölge metni/);
});

test("clicks inside open shadow roots", async () => {
  const report = await runOnTrickyPage({ click: { button: "Gölge düğmesi" } }, { wait: { text: "gölge tıklandı" } });
  assert.equal(report.status, "done", report.reason);
});

test("types dates, reports truncated values and clears fields", async () => {
  const report = await runOnTrickyPage(
    { type: { field: "Tarih", text: "2026-12-26" } },
    { type: { field: "Kısa", text: "abcdef" } },
  );
  assert.equal(report.status, "done", report.reason);
  assert.match(report.notes![0], /"abc"/);
  assert.match((await viewPage(session)).view!, /\[field: Tarih = "2026-12-26"\]/);
  await runTask(session, [{ type: { field: "Kısa", clear: true } }]);
  assert.match((await viewPage(session)).view!, /\[field: Kısa\]/);
});

test("follows a link that opens a new tab", async () => {
  const report = await runOnTrickyPage({ click: { link: "Yeni sekme" } }, { wait: { text: "Sipariş alındı" } });
  assert.equal(report.status, "done", report.reason);
  assert.match(report.notes![0], /new tab/i);
});

test("reports navigation problems", async () => {
  const missing = await runTask(session, [{ goto: `${site.url}/missing` }]);
  assert.match(missing.notes![0], /HTTP 404/);
  const unreachable = await runTask(session, [{ goto: "http://127.0.0.1:1/" }]);
  assert.equal(unreachable.status, "stopped");
  const local = await runTask(session, [{ goto: "file:///C:/Windows/win.ini" }]);
  assert.equal(local.status, "stopped");
  assert.match(local.reason!, /http/);
});

test("stops when a wait times out", async () => {
  const report = await runOnTrickyPage({ wait: { text: "asla gelmez", timeoutMs: 300 } });
  assert.equal(report.status, "stopped");
  assert.match(report.reason!, /300 ms/);
});

test("runs isolated sessions side by side", async () => {
  const other = await browser.openSession();
  const readStorage: Step = { read: { name: "stored", selector: "#stored" } };
  try {
    const [saved, submitted] = await Promise.all([
      runTask(session, [{ goto: `${site.url}/storage` }, { click: { button: "Kaydet" } }, readStorage]),
      runTask(other, [
        { goto: `${site.url}/form` },
        { type: { field: "Ad", text: "Deneme" } },
        { click: { button: "Gönder" } },
        { wait: { text: "Teşekkürler" } },
      ]),
    ]);
    assert.equal(saved.data!.stored, "cookie: who=me, storage: me");
    assert.equal(submitted.status, "done", submitted.reason);
    const isolated = await runTask(other, [{ goto: `${site.url}/storage` }, readStorage]);
    assert.equal(isolated.data!.stored, "cookie: none, storage: none");
  } finally {
    await other.close();
  }
});

test("waits for client-side rendering and clicks unmarked clickable containers", async () => {
  const { view } = await runTask(session, [{ goto: `${site.url}/app` }], true);
  const name = view!.match(/\[button: (Uzun hikaye kartı .*)\]/)?.[1];
  assert.ok(name && name.length > 150, view);
  const report = await runTask(session, [{ click: { button: `${name.slice(0, 40)}…` } }, { wait: { text: "kart açıldı" } }]);
  assert.equal(report.status, "done", report.reason);
});

test("names fields after nearby labels that are not linked to them", async () => {
  const report = await runOnTrickyPage({ type: { field: "Şehir", text: "İzmir" } });
  assert.equal(report.status, "done", report.reason);
  const { view } = await viewPage(session);
  assert.match(view, /\[field: Takma ad\]/);
  assert.match(view, /\[field: Şehir = "İzmir"\]/);
});

test("keeps the scroll position of visible elements and scrolls only to hidden ones", async () => {
  const report = await runTask(session, [
    { goto: `${site.url}/reader` },
    { click: { button: "Uzun sayfa" } },
    { click: { button: "Uzun sayfa" } },
    { wait: { text: "sonraki sayfa" } },
    { click: { button: "Uzak" } },
    { wait: { text: "uzak tıklandı" } },
  ]);
  assert.equal(report.status, "done", report.reason);
});
