import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { resolveExecutable } from "../src/browser/browser-choice.js";
import type { CdpClient } from "../src/browser/cdp-client.js";
import { EXTENSION_DIRECTORY, EXTENSION_ID, EXTENSION_ORIGIN } from "../src/browser/extension-link.js";
import { settingsSchema } from "../src/config/settings.js";
import { ExtensionHub } from "../src/extension/extension-hub.js";
import { JobDesk } from "../src/extension/job-desk.js";
import { poll } from "../src/shared/time.js";
import { JobHistory } from "../src/tasks/job-history.js";
import { SavedJobs } from "../src/tasks/saved-jobs.js";
import { startPageServer } from "./support/page-server.js";
import { startPipedBrowser } from "./support/piped-browser.js";

const FORM = `<form method="post" action="/tamam"><label>Ad <input name="ad"></label><label>Şifre <input name="sifre" type="password"></label><button>Gönder</button></form>`;

const LIST = `<h1 id="baslik">Stok</h1><table><tr><th>Ürün</th><th>Adet</th></tr><tr><td>Kalem</td><td id="kalem">5</td></tr><tr><td>Defter</td><td>9</td></tr></table>`;

let site: Awaited<ReturnType<typeof startPageServer>>;
let directory: string;
let user: ChildProcess;
let client: CdpClient;
let hub: ExtensionHub;
let jobs: SavedJobs;
let background: string;
let popup: { targetId: string; sessionId: string };
const opened: string[] = [];

type Target = { targetId: string; url: string; type: string };

async function openTab(url: string): Promise<{ targetId: string; sessionId: string }> {
  const { targetId } = await client.send("Target.createTarget", { url });
  const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
  await until(() => evaluate(sessionId, `document.readyState === "complete" && location.href.startsWith(${JSON.stringify(url)})`), `opening ${url}`);
  opened.push(targetId);
  return { targetId, sessionId };
}

async function evaluate(sessionId: string, expression: string): Promise<any> {
  const { result, exceptionDetails } = await client.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true }, sessionId);
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

async function until(check: () => Promise<any>, what: string): Promise<any> {
  const value = await poll(() => check().catch(() => undefined), { until: Boolean, timeoutMs: 15_000, intervalMs: 100 });
  assert.ok(value, `did not happen: ${what}; the popup shows: ${popup && await evaluate(popup.sessionId, "document.body.innerText")}`);
  return value;
}

const popupShows = (text: string) => until(() => evaluate(popup.sessionId, `document.body.innerText.includes(${JSON.stringify(text)})`), text);
const pressInPopup = (text: string) => until(() => evaluate(popup.sessionId, `(() => { const button = [...document.querySelectorAll("button")].find((item) => item.textContent === ${JSON.stringify(text)} && item.offsetParent && !item.disabled); button?.click(); return Boolean(button); })()`), `the button ${text}`);
const typeInPopup = (label: string, text: string) => until(() => evaluate(popup.sessionId, `(() => { const field = [...document.querySelectorAll("label")].find((item) => item.textContent === ${JSON.stringify(label)} && item.offsetParent)?.querySelector("input"); if (field) field.value = ${JSON.stringify(text)}; return Boolean(field); })()`), `the field ${label}`);

async function typeOnPage(sessionId: string, selector: string, text: string): Promise<void> {
  await evaluate(sessionId, `document.querySelector(${JSON.stringify(selector)}).focus()`);
  await client.send("Input.insertText", { text }, sessionId);
}

async function clickOnPage(sessionId: string, selector: string): Promise<void> {
  const { x, y } = await evaluate(sessionId, `(() => { const { x, y, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await client.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, sessionId);
}

async function startRecording(name: string, tab: { targetId: string }): Promise<void> {
  await typeInPopup("İşin adı", name);
  await client.send("Target.activateTarget", { targetId: tab.targetId });
  await pressInPopup("Kaydı başlat");
  await popupShows(`"${name}" kaydediliyor`);
}

const listPages = async (): Promise<Target[]> => (await client.send("Target.getTargets")).targetInfos.filter(({ type }: Target) => type === "page");

function ask(path: string, origin: string | undefined, host = hub.address): Promise<number> {
  return new Promise((resolve, reject) => {
    const [hostname, port] = hub.address.split(":");
    request({ hostname, port, path, method: "POST", headers: { host, ...(origin && { origin }) } }, (response) => {
      response.resume();
      resolve(response.statusCode!);
    }).once("error", reject).end("null");
  });
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-extension-jobs-"));
  process.env.TEKMIL_CONFIG = join(directory, "tekmil.config.json");
  await writeFile(process.env.TEKMIL_CONFIG, "{}");
  site = await startPageServer({ "/form": FORM, "/tamam": "<h1>Kaydedildi</h1>", "/liste": LIST, "/ode": "<button onclick=\"document.title='Ödendi'\">Şimdi öde</button>" });
  const settings = settingsSchema.parse({ browser: { connect: "extension" }, data: { directory: join(directory, "data") }, jobs: { directory: join(directory, "jobs"), permissions: { yasak: "never" } } });
  jobs = new SavedJobs(settings.jobs);
  hub = new ExtensionHub(new JobDesk(settings), 0);
  assert.ok(await hub.listen());
  await mkdir(join(directory, "user"));
  ({ process: user, client } = startPipedBrowser(await resolveExecutable(settingsSchema.parse({}).browser), join(directory, "user")));
  assert.equal((await client.send("Extensions.loadUnpacked", { path: EXTENSION_DIRECTORY })).id, EXTENSION_ID);
  popup = await openTab(`chrome-extension://${EXTENSION_ID}/popup.html?port=${hub.address.split(":")[1]}`);
  opened.pop();
  const worker = (await client.send("Target.getTargets")).targetInfos.find(({ type, url }: Target) => type === "service_worker" && url.includes(EXTENSION_ID));
  background = (await client.send("Target.attachToTarget", { targetId: worker.targetId, flatten: true })).sessionId;
  await evaluate(background, `hub = ${JSON.stringify(hub.address)}; true`);
});
afterEach(async () => {
  for (const targetId of opened.splice(0)) await client.send("Target.closeTarget", { targetId }).catch(() => {});
});
after(async () => {
  hub?.close();
  site?.close();
  const closed = new Promise((resolve) => user?.once("exit", resolve));
  user?.kill();
  await closed;
  await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test("records what the user does in the tab in front, without the password, and leaves the tab open", async () => {
  await popupShows("Henüz kayıtlı iş yok.");
  const tab = await openTab(`${site.url}/form`);
  await startRecording("form gönder", tab);
  await typeOnPage(tab.sessionId, "[name=ad]", "Ada");
  await typeOnPage(tab.sessionId, "[name=sifre]", "cokGizli42");
  await clickOnPage(tab.sessionId, "button");
  await until(() => evaluate(tab.sessionId, `document.body.innerText.includes("Kaydedildi")`), "the form was sent");
  await popupShows("4 adım");
  await pressInPopup("Bitir ve kaydet");
  await popupShows(`"form gönder" kaydedildi.`);
  await pressInPopup("Tamam");
  await popupShows("form gönder");
  assert.ok((await listPages()).some(({ targetId }) => targetId === tab.targetId));
  const content = await readFile(join(directory, "jobs", "form gönder.json"), "utf8");
  assert.doesNotMatch(content, /cokGizli42/);
  assert.deepEqual((await jobs.describe())[0]!.inputs, ["Şifre"]);
});

test("runs a saved job in a new tab with the given password and keeps the result open", async () => {
  site.received.length = 0;
  await pressInPopup("form gönder");
  await typeInPopup("Şifre", "yeniSifre7");
  await pressInPopup("Çalıştır");
  await popupShows(`"form gönder" tamamlandı.`);
  assert.match(decodeURIComponent(site.received[0]!), /ad=Ada&sifre=yeniSifre7/);
  assert.ok((await listPages()).some(({ url }) => url === `${site.url}/tamam`));
  assert.doesNotMatch(await evaluate(popup.sessionId, "document.body.innerText"), /yeniSifre7/);
  await pressInPopup("Tamam");
});

test("asks for a password only on the page when it was left out and goes on with what is typed there", async () => {
  site.received.length = 0;
  const known = new Set((await listPages()).map(({ targetId }) => targetId));
  await pressInPopup("form gönder");
  await pressInPopup("Çalıştır");
  await popupShows("Şifre gerekiyor.");
  const page = (await listPages()).find(({ targetId, url }) => !known.has(targetId) && url.endsWith("/form"))!;
  const { sessionId } = await client.send("Target.attachToTarget", { targetId: page.targetId, flatten: true });
  await typeOnPage(sessionId, "[name=sifre]", "sayfadaYazilan");
  await pressInPopup("Devam et");
  await popupShows(`"form gönder" tamamlandı.`);
  assert.match(decodeURIComponent(site.received[0]!), /ad=Ada&sifre=sayfadaYazilan/);
  await pressInPopup("Tamam");
});

test("asks in the popup before it pays and stops when the user refuses", async () => {
  await jobs.save("öde", [{ goto: `${site.url}/ode` }, { click: { button: "Şimdi öde" } }]);
  await pressInPopup("öde");
  await pressInPopup("Çalıştır");
  await pressInPopup("İşi bitir");
  await popupShows(`"öde" tamamlanamadı.`);
  assert.ok((await listPages()).some(({ url }) => url === `${site.url}/ode`));
  assert.ok(!(await client.send("Target.getTargets")).targetInfos.some(({ title }: { title: string }) => title === "Ödendi"));
  await pressInPopup("Tamam");
});

test("saves nothing when the user discards the recording", async () => {
  const tab = await openTab(`${site.url}/form`);
  await startRecording("vazgeçilen", tab);
  await typeOnPage(tab.sessionId, "[name=ad]", "Ada");
  await pressInPopup("Vazgeç");
  await popupShows("Kayıtlı işler");
  assert.equal(await jobs.has("vazgeçilen"), false);
});

test("keeps what was recorded when the user closes the tab", async () => {
  const tab = await openTab(`${site.url}/form`);
  await startRecording("yarım kalan", tab);
  await typeOnPage(tab.sessionId, "[name=ad]", "Ada");
  await popupShows("2 adım");
  await client.send("Target.closeTarget", { targetId: tab.targetId });
  await popupShows(`"yarım kalan" kaydedildi.`);
  assert.equal((await jobs.load("yarım kalan")).length, 2);
  await pressInPopup("Tamam");
});

test("explains a name in use and a page that cannot be recorded", async () => {
  await jobs.save("var olan", [{ goto: `${site.url}/form` }]);
  await typeInPopup("İşin adı", "var olan");
  await pressInPopup("Kaydı başlat");
  await popupShows("Bu adla bir iş var.");
  const { targetId } = await client.send("Target.createTarget", { url: "chrome://version" });
  opened.push(targetId);
  await typeInPopup("İşin adı", "iç sayfa");
  await client.send("Target.activateTarget", { targetId });
  await pressInPopup("Kaydı başlat");
  await popupShows("Bu sayfa kaydedilemez.");
  await pressInPopup("Tamam");
  await popupShows("Kayıtlı işler");
});

test("hides jobs that the user does not allow", async () => {
  await jobs.save("yasak", [{ goto: `${site.url}/form` }]);
  await jobs.save("serbest", [{ goto: `${site.url}/form` }]);
  await popupShows("serbest");
  assert.doesNotMatch(await evaluate(popup.sessionId, "document.body.innerText"), /yasak/);
});

test("answers only the extension", async () => {
  assert.equal(await ask("/state", EXTENSION_ORIGIN), 200);
  assert.equal(await ask("/state", undefined), 403);
  assert.equal(await ask("/state", "https://example.com"), 403);
  assert.equal(await ask("/state", EXTENSION_ORIGIN, "example.com:80"), 403);
});

test("lets two connections work at the same time", async () => {
  await jobs.save("bekleyen", [{ goto: `${site.url}/ode` }, { click: { button: "Şimdi öde" } }]);
  await pressInPopup("bekleyen");
  await pressInPopup("Çalıştır");
  await popupShows("Devam et");
  const other = new ExtensionHub(new JobDesk(settingsSchema.parse({ browser: { connect: "extension" }, jobs: { directory: join(directory, "jobs") } })), 0);
  assert.ok(await other.listen());
  const second = await openTab(`chrome-extension://${EXTENSION_ID}/popup.html?port=${other.address.split(":")[1]}`);
  const press = (text: string) => until(() => evaluate(second.sessionId, `(() => { const button = [...document.querySelectorAll("button")].find((item) => item.textContent === ${JSON.stringify(text)} && item.offsetParent); button?.click(); return Boolean(button); })()`), text);
  await press("serbest");
  await press("Çalıştır");
  await until(() => evaluate(second.sessionId, `document.body.innerText.includes('"serbest" tamamlandı.')`), "the second job ends");
  other.close();
  await pressInPopup("Devam et");
  await popupShows(`"bekleyen" tamamlandı.`);
  await pressInPopup("Tamam");
});

async function pick(kind: "track" | "collect", selector: string, { targetId, sessionId }: { targetId: string; sessionId: string }): Promise<void> {
  await client.send("Target.activateTarget", { targetId });
  await evaluate(sessionId, `getSelection().selectAllChildren(document.querySelector(${JSON.stringify(selector)}))`);
  const tabId = await evaluate(background, `chrome.tabs.query({ active: true, url: ${JSON.stringify(`${site.url}/liste`)} }).then(([{ id }]) => id)`);
  await evaluate(background, `pick("${kind}", ${tabId})`);
}

const runHere = async (name: string) => {
  await pressInPopup(name);
  await pressInPopup("Çalıştır");
};

test("follows a selected value and tells when it changed", async () => {
  const tab = await openTab(`${site.url}/liste`);
  await pick("track", "#kalem", tab);
  await popupShows(`"Deneme" tamamlandı.`);
  await popupShows("değer: 5");
  await pressInPopup("Tamam");
  await until(async () => (await listPages()).filter(({ url }) => url === `${site.url}/liste`).length === 1, "the tab of the first reading closes");
  site.pages["/liste"] = LIST.replace(">5<", ">3<");
  await runHere("Deneme");
  await popupShows("Sonuç değişti");
  await popupShows("değer: 3");
  await pressInPopup("Tamam");
  await runHere("Deneme");
  await popupShows(`"Deneme" tamamlandı.`);
  assert.doesNotMatch(await evaluate(popup.sessionId, "document.body.innerText"), /Sonuç değişti/);
  await pressInPopup("Tamam");
  await pressInPopup("Deneme");
  await popupShows("Tamamlandı, sonuç değişti");
  await evaluate(popup.sessionId, `[...document.querySelectorAll(".history button")].find((item) => item.offsetParent && item.textContent.includes("sonuç değişti")).click()`);
  const details = await evaluate(popup.sessionId, `[...document.querySelectorAll(".details")].filter((item) => item.offsetParent).map((item) => item.innerText).join()`);
  assert.match(details, /✓ .*\/liste sayfasını aç · [\d,]+ sn\s+✓ .*değer/);
  assert.match(details, /değer: 3/);
  await pressInPopup("Deneme");
  assert.equal((await new JobHistory(settingsSchema.parse({ jobs: { directory: join(directory, "jobs") } })).read("Deneme")).length, 3);
});

test("opens the full details of a run with its pictures and video, and only with a link from the popup", async () => {
  await pressInPopup("form gönder");
  await typeInPopup("Şifre", "gizli123");
  await evaluate(popup.sessionId, `[...document.querySelectorAll("label.choice input")].filter((box) => box.offsetParent).forEach((box) => box.click())`);
  await pressInPopup("Çalıştır");
  await popupShows(`"form gönder" tamamlandı.`);
  await pressInPopup("Tamam");
  await pressInPopup("form gönder");
  await evaluate(popup.sessionId, `[...document.querySelectorAll(".history button")].find((item) => item.offsetParent).click()`);
  await pressInPopup("Tam ayrıntı");
  const page = await until(async () => (await listPages()).find(({ url }) => url.includes("/details/")), "the details page");
  opened.push(page.targetId);
  const { sessionId } = await client.send("Target.attachToTarget", { targetId: page.targetId, flatten: true });
  await until(() => evaluate(sessionId, `document.querySelector("video")?.readyState >= 1 && document.querySelectorAll("img").length > 0`), "the video and the pictures");
  await evaluate(sessionId, `document.querySelector("video").currentTime = 0.3`);
  await until(() => evaluate(sessionId, `document.querySelector("video").currentTime === 0.3`), "moving inside the video");
  const shown = await evaluate(sessionId, "document.documentElement.outerHTML");
  assert.match(shown, /form gönder/);
  assert.doesNotMatch(shown, /gizli123/);
  const [, key, id] = /details\/([^/]+)\/([^.]+)/.exec(page.url)!;
  assert.equal((await fetch(page.url)).status, 200);
  assert.equal((await fetch(page.url.replace(key!, id!))).status, 404);
});

test("removes runs older than the chosen period together with their pictures and video", async () => {
  const settings = settingsSchema.parse({ jobs: { directory: join(directory, "old-runs"), historyDays: 7 } });
  const history = new JobHistory(settings);
  const performed = { steps: [], control: { progress: { states: [], durations: [] } } } as unknown as Parameters<JobHistory["add"]>[1];
  for (const kind of ["old", "new"]) {
    const run = await history.add("iş", performed, { status: "done", data: {} });
    await history.addDetails("iş", run, () => ({ html: kind, webm: kind }));
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const path = join(directory, "old-runs", "iş.history");
  const [recent, old] = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify([recent, { ...old, at: new Date(Date.now() - 8 * 86_400_000).toISOString() }]));
  await history.removeExpired();
  assert.deepEqual((await history.read("iş")).map(({ id }) => id), [recent.id]);
  assert.deepEqual((await readdir(join(directory, "old-runs", "history"))).sort(), [`${recent.id}.html`, `${recent.id}.webm`]);
});

test("changes the kept period from the popup and remembers it", async () => {
  await evaluate(popup.sessionId, `(() => { const choice = document.querySelector("select"); choice.value = "90"; choice.dispatchEvent(new Event("change")); })()`);
  const saved = await until(async () => { const stored = JSON.parse(await readFile(process.env.TEKMIL_CONFIG!, "utf8")); return stored.jobs && stored; }, "saving the period");
  assert.equal(saved.jobs.historyDays, 90);
});

test("exports the table that holds the selection from the page as it is", async () => {
  const tab = await openTab(`${site.url}/liste`);
  await evaluate(tab.sessionId, `document.querySelector("#kalem").textContent = "42"`);
  await pick("collect", "#kalem", tab);
  await popupShows("Tablo kaydedildi.");
  const [file] = (await readdir(join(directory, "data"))).filter((name) => name.endsWith(".csv"));
  assert.match(await readFile(join(directory, "data", file!), "utf8"), /Ürün.*Adet[^]*Kalem.*42[^]*Defter.*9/);
  await pressInPopup("Tamam");
  await pick("collect", "#baslik", tab);
  await popupShows("Seçtiğin yer bir tablonun içinde değil.");
  assert.equal(await evaluate(background, "chrome.action.getBadgeText({})"), "✕");
  await pressInPopup("Tamam");
});

test("puts the jobs of the open site first, finds a job by name and starts it with Enter", async () => {
  await jobs.save("Başka iş", [{ goto: "https://a.example/" }]);
  await jobs.save("Işık fiyatı", [{ goto: `${site.url}/liste` }]);
  const tab = await openTab(`${site.url}/liste`);
  await client.send("Target.activateTarget", { targetId: tab.targetId });
  await popupShows("Başka iş");
  await popupShows("Işık fiyatı");
  await popupShows("Bu sitede");
  const text = await evaluate(popup.sessionId, "document.body.innerText");
  assert.ok(text.indexOf("Işık fiyatı") < text.indexOf("a.example") && text.indexOf("a.example") < text.indexOf("Başka iş"));
  const search = (words: string) => evaluate(popup.sessionId, `(() => { const field = document.querySelector("[type=search]"); field.value = ${JSON.stringify(words)}; field.dispatchEvent(new Event("input")); return document.body.innerText; })()`);
  assert.match(await search("yokboyle"), /Bu adla iş yok/);
  const found = await search("isik");
  assert.match(found, /Işık fiyatı/);
  assert.doesNotMatch(found, /Başka iş/);
  await evaluate(popup.sessionId, `document.querySelector("[type=search]").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))`);
  await popupShows(`"Işık fiyatı" tamamlandı.`);
  await pressInPopup("Tamam");
});

test("shows on the button how many jobs the open site has", async () => {
  await evaluate(background, `chrome.action.setBadgeText({ text: "" })`);
  await openTab(`${site.url}/liste`);
  const { length } = (await jobs.describe()).filter(({ name }) => !["Başka iş", "yasak"].includes(name));
  const read = `chrome.tabs.query({ active: true, url: ${JSON.stringify(`${site.url}/liste`)} }).then(([{ id }]) => chrome.action.getBadgeText({ tabId: id }))`;
  await until(async () => await evaluate(background, read) === String(length), `the number ${length}`);
});

test("marks a job whose last run failed", async () => {
  await jobs.save("bozuk", [{ goto: `${site.url}/form` }, { wait: { text: "hiç çıkmayacak", timeoutMs: 100 } }]);
  await runHere("bozuk");
  await popupShows(`"bozuk" tamamlanamadı.`);
  await pressInPopup("Tamam");
  await popupShows("bozuk ✕");
});
