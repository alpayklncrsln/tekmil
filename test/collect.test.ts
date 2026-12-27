import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { sleep } from "../src/shared/time.js";
import { RunControl } from "../src/tasks/run-control.js";
import { NamedFiles } from "../src/shared/named-files.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";

const settings = settingsSchema.parse({ timing: { waitTimeoutMs: 3_000, elementTimeoutMs: 700 } });

let site: FixtureSite;
let browser: Browser;
let session: Session;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-data-"));
  [site, browser] = await Promise.all([startFixtureSite(), Browser.launch({ ...settings, data: { directory } })]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const collectRates = (name: string, waitMs = 0): Step[] => [{ goto: `${site.url}/rates` }, { collect: { name, next: { link: "Sonraki" }, waitMs } }];

async function readFiles(name: string): Promise<{ csv: string; json: any }> {
  const files = (await readdir(directory)).filter((file) => file.startsWith(`${name} `)).sort();
  const read = (extension: string) => readFile(join(directory, files.find((file) => file.endsWith(extension))!), "utf8");
  return { csv: await read(".csv"), json: JSON.parse(await read(".json")) };
}

test("collects a table over several pages with its source", async () => {
  const { status, reason, data } = await runTask(session, collectRates("kurlar"));
  assert.equal(status, "done", reason);
  const [summary, path, ...sample] = data!.kurlar as string[];
  assert.equal(summary, "7 rows from 3 pages");
  assert.match(path, /kurlar \d{4}-\d\d-\d\d .*\.csv and \.json$/);
  assert.equal(sample.length, 3);
  const { csv, json } = await readFiles("kurlar");
  assert.equal(csv.split("\r\n").length, 9);
  assert.match(csv, /^\uFEFFKod,Değişim,Not\r\nKOD1,"\+2,0",'=1\+1\r\nKOD2,"-1,1",/);
  assert.deepEqual(json.pages.map(({ url, rows }: { url: string; rows: number }) => [new URL(url).search, rows]), [["", 3], ["?page=2", 3], ["?page=3", 1]]);
  assert.ok(Date.parse(json.pages[0].collectedAt) > 0);
});

test("collects chosen columns from an endless list", async () => {
  const { data, reason } = await runTask(session, [{ goto: `${site.url}/endless` }, { collect: { name: "makaleler", rows: ".card", columns: { title: "h2", link: "a@href" }, next: "scroll", waitMs: 0 } }]);
  assert.match(String(data?.makaleler), /^12 rows/, reason);
  const { json } = await readFiles("makaleler");
  assert.deepEqual(json.rows[11], { title: "Makale 12", link: `${site.url}/paper/12` });
});

test("finds a list from the text of one item", async () => {
  const { data, reason } = await runTask(session, [{ goto: `${site.url}/list` }, { collect: { name: "ürünler", like: "KIRMIZI DEFTER 5" } }]);
  assert.match(String(data?.["ürünler"]), /^12 rows/, reason);
  const { json } = await readFiles("ürünler");
  assert.deepEqual(json.rows[4], { title: "Kırmızı defter 5", prices: "60 TL", link: `${site.url}/product?id=5`, text: "Kırmızı defter 5 60 TL" });
  assert.match((await runTask(session, [{ goto: `${site.url}/list` }, { collect: { name: "yok", like: "Mor kalem" } }])).reason!, /Nothing to collect for "Mor kalem"/);
});

test("respects limits and never overwrites earlier data", async () => {
  const limited: Step[] = [{ goto: `${site.url}/rates` }, { collect: { name: "sınırlı", next: { link: "Sonraki" }, maxPages: 2, maxRows: 4, waitMs: 0 } }];
  await runTask(session, limited);
  const { data } = await runTask(session, limited);
  assert.match(String(data!["sınırlı"]), /^4 rows from 2 pages \(stopped at maxPages\)/);
  assert.equal((await readdir(directory)).filter((file) => file.startsWith("sınırlı ")).length, 4);
});

test("keeps every file when several jobs save under one name at the same moment", async () => {
  const files = new NamedFiles(directory, "data", "");
  const paths = await Promise.all(Array.from({ length: 12 }, (_, index) => files.writeNew("aynı ad", { ".csv": `${index}`, ".json": `${index}` })));
  assert.equal(new Set(paths).size, 12);
  assert.deepEqual(await Promise.all(paths.map((path) => readFile(`${path}.json`, "utf8"))), paths.map((_, index) => `${index}`));
});

test("stays polite between pages that are loaded from the site", async () => {
  const startedAt = Date.now();
  await runTask(session, collectRates("nazik", 900));
  assert.ok(Date.now() - startedAt >= 900);
});

test("continues collecting after a pause without losing rows", async () => {
  const steps = collectRates("duraklı", 400);
  const control = new RunControl(steps.length, settings.control);
  const report = runTask(session, steps, undefined, control);
  while (control.progress.states[1] !== "active") await sleep(10);
  await sleep(250);
  control.apply({ action: "pause" });
  await sleep(600);
  control.apply({ action: "resume" });
  assert.match(String((await report).data!["duraklı"]), /^7 rows from 3 pages/);
});

test("says when there is nothing to collect", async () => {
  const { reason } = await runTask(session, [{ goto: `${site.url}/confirmation` }, { collect: { name: "boş" } }]);
  assert.match(reason!, /Nothing to collect for "table 1"/);
});

const collectPrices = (rows: string, rest: object = {}): Step[] => [
  { goto: `${site.url}/prices` },
  { collect: { name: "fiyat", rows, columns: { kod: "b", fiyat: "i" }, key: "kod", ...rest } },
];

test("fails on missing, repeated or too few rows, but keeps the file", async () => {
  const { status, reason, data } = await runTask(session, collectPrices(".item", { required: ["fiyat"], minRows: 9 }));
  assert.equal(status, "stopped");
  assert.match(reason!, /at least 9 rows, found 4; "fiyat" is empty in 1 rows, first in row 4; "kod" repeats in 1 values, such as "A"/);
  assert.match(String(data!.fiyat), /^4 rows/);
  const { json } = await readFiles("fiyat");
  assert.deepEqual(json.rows[3], { kod: "A", fiyat: null });
});

test("reports what changed since the last sound run", async () => {
  const other = await startFixtureSite();
  try {
    const visit = (): Step[] => [{ goto: `${other.url}/rates` }, { collect: { name: "fark", key: "Kod", compareWithLast: true } }];
    assert.match(String((await runTask(session, visit())).data!.fark), /^3 rows from 1 pages,[^,]+,\{/);
    const [, , summary, ...samples] = (await runTask(session, [{ goto: `${other.url}/rates?page=2` }, visit()[1]])).data!.fark as string[];
    assert.match(summary, /: 3 added, 3 removed, 0 changed$/);
    assert.match(samples[0], /^added .*KOD4/);
  } finally {
    other.close();
  }
});

test("keeps a verifiable copy of a page as HTML and PDF", async () => {
  const { status, reason, data } = await runTask(session, [{ goto: `${site.url}/confirmation` }, { archive: { name: "kaynak" } }, { archive: { name: "belge", format: "pdf" } }]);
  assert.equal(status, "done", reason);
  for (const [name, start] of [["kaynak", "From: "], ["belge", "%PDF-"]]) {
    const [path, source, hash] = data![name] as string[];
    const content = await readFile(path);
    assert.ok(content.toString("latin1").startsWith(start));
    assert.match(source, /\/confirmation at \d{4}-/);
    assert.equal(hash, `sha256 ${createHash("sha256").update(content).digest("hex")}`);
  }
});
