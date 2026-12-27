import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startHardSite, type HardSite } from "./support/hard-site.js";

let site: HardSite;
let browser: Browser;
let session: Session;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-details-"));
  await writeFile(join(directory, "cv.pdf"), "örnek");
  [site, browser] = await Promise.all([startHardSite(), Browser.launch(settingsSchema.parse({ data: { directory }, files: { uploadDirectory: directory } }))]);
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
  assert.equal(report.status, "done", `${report.reason}\n${report.view ?? ""}`.slice(0, 1_000));
  return report;
}


const readLog = { read: { name: "log", selector: "#log" } };

test("fills text, lists and boxes in one step", async () => {
  await succeeds([open("/details"), { fill: { Ad: "Ada", Şehir: "Iğdır", Bülten: false, Onay: true } }, { expect: { field: "Ad", value: "Ada" } }, { expect: { field: "Şehir", value: "Iğdır" } }, { expect: { field: "Bülten", value: "unchecked" } }, { expect: { field: "Onay", value: "checked" } }]);
  assert.match((await runTask(session, [{ fill: { Yok: "x" } }])).reason!, /"Yok".* not found/);
});

test("double-clicks, right-clicks and clicks with a key held", async () => {
  const on = { button: "Dosya" };
  const { data } = await succeeds([open("/details"), { mouse: { on, double: true } }, { mouse: { on, button: "right" } }, { mouse: { on, keys: ["Control"] } }, readLog]);
  assert.equal(data!.log, "çift;sağ;ctrl;");
});

test("types key by key where the page listens to keys", async () => {
  const { data } = await succeeds([open("/details"), { type: { field: "Ara", text: "aĞ1", slowly: true } }, readLog, { expect: { field: "Ara", value: "aĞ1" } }]);
  assert.equal(data!.log, "tuş a;tuş Ğ;tuş 1;");
});

test("chooses several options at once and refuses that for a single list", async () => {
  const { data } = await succeeds([open("/details"), { select: { field: "Diller", option: ["Almanca", "Fransızca"] } }, { read: { name: "chosen", selector: "select[multiple] option:checked" } }]);
  assert.deepEqual([data!.chosen].flat(), ["Almanca", "Fransızca"]);
  assert.equal((await runTask(session, [{ select: { field: "Şehir", option: ["Seçin", "Iğdır"] } }])).status, "stopped");
});

test("drops a file on a part of the page", async () => {
  const { data } = await succeeds([open("/details"), { drop: { on: { selector: ".dropzone" }, file: "cv.pdf" } }, readLog]);
  assert.equal(data!.log, "bırakıldı cv.pdf;");
  assert.equal((await runTask(session, [{ drop: { on: { selector: ".dropzone" }, file: "../cv.pdf" } }])).status, "stopped");
});

test("goes back, but not before the first page", async () => {
  await succeeds([open("/details"), open("/plain"), { back: true }, { wait: { url: "/details" } }]);
  const other = await browser.openSession();
  try {
    assert.match((await runTask(other, [open("/plain"), { back: true }])).reason!, /no earlier page/);
  } finally {
    await other.close();
  }
});

test("lists what the page sent and logged, without secrets", async () => {
  const { data } = await succeeds([open("/details"), { wait: { stableMs: 300 } }, { traffic: { name: "list" } }, { traffic: { name: "orders", contains: "/api/orders", body: true } }, { console: { name: "log" } }]);
  assert.match([data!.list].flat().join("\n"), /GET http.*\/api\/orders\?sayfa=1 200 fetch/);
  assert.match(data!.orders as string, /"id":7/);
  assert.doesNotMatch(data!.orders as string, /gizli-deger/);
  assert.match([data!.log].flat().join(), /log: sayfa hazır/);
  const later = await succeeds([open("/plain"), { traffic: { name: "list" } }]);
  assert.doesNotMatch([later.data!.list].flat().join(), /orders/);
});

test("saves a picture of the screen, one part or the whole page", async () => {
  const { data } = await succeeds([open("/details"), { picture: { name: "ekran" } }, { picture: { name: "parca", selector: ".dropzone" } }, { picture: { name: "tam", full: true } }]);
  const sizes = await Promise.all(["ekran", "parca", "tam"].map(async (name) => {
    const image = await readFile(data![name] as string);
    return [image.readUInt32BE(16), image.readUInt32BE(20)];
  }));
  assert.deepEqual(sizes[0], JSON.parse(await session.runScript("return JSON.stringify([innerWidth, innerHeight])") as string));
  assert.ok(sizes[1][0] <= 204 && sizes[1][1] <= 84, String(sizes[1]));
  assert.ok(sizes[2][1] > 3_000, String(sizes[2]));
});

test("shows the page as printed or with more contrast", async () => {
  const heading = (pseudo: string) => ({ script: { name: "content", code: `return getComputedStyle(document.querySelector("h1"), "${pseudo}").content` } });
  const printed = await succeeds([{ environment: { print: true } }, open("/details"), heading("::after")]);
  assert.match(printed.data!.content as string, /yazdırma/);
  const contrasted = await succeeds([{ environment: { contrast: "more" } }, open("/details"), heading("::before")]);
  assert.match(contrasted.data!.content as string, /karşıt/);
});

test("repeats a click that never reached the page, once", async () => {
  await succeeds([open("/details")]);
  const click = session.remote.click.bind(session.remote);
  let sent = 0;
  session.remote.click = async (...input) => { if (++sent > 1) await click(...input); };
  await succeeds([{ click: { link: "Başka" } }, { wait: { url: "/plain" } }]);
  assert.equal(sent, 2);
});
