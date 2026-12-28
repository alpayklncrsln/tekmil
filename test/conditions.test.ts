import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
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
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-files-"));
  const settings = settingsSchema.parse({
    timing: { waitTimeoutMs: 1_500 },
    network: { slow: { latencyMs: 700 } },
    files: { uploadDirectory: directory, downloadDirectory: join(directory, "downloads") },
    visual: { directory: join(directory, "baselines") },
  });
  [site, browser] = await Promise.all([startFixtureSite(), Browser.launch(settings)]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const open = (path: string): Step => ({ goto: site.url + path });
const stockShows = (text: string): Step => ({ wait: { text, timeoutMs: 1_500 } });

test("attaches a file from the upload folder and refuses anything outside it", async () => {
  await writeFile(join(directory, "belge.txt"), "merhaba");
  const attach = (file: string): Step[] => [open("/files"), { upload: { field: "Belge", file } }];
  const { status, reason } = await runTask(session, [...attach("belge.txt"), { wait: { text: "belge.txt: merhaba" } }]);
  assert.equal(status, "done", reason);
  for (const outside of ["../secret.txt", process.execPath]) {
    assert.match((await runTask(session, attach(outside))).reason!, /in the upload folder/);
  }
});

test("lets a confined browser download into its own folder and moves the file out", async () => {
  const landing = join(directory, "landing");
  session.files.landingDirectory = landing;
  const { data, reason } = await runTask(session, [open("/files"), { download: { link: "Raporu indir", name: "report" } }]);
  const path = String(data?.report).replace(/ \(7 bytes\)$/, "");
  assert.equal(dirname(path), join(directory, "downloads"), reason);
  assert.equal(await readFile(path, "utf8"), "ad,adet");
  assert.deepEqual(await readdir(landing), []);
  await rm(path);
});

test("downloads a file, never overwrites one, and says when none comes", async () => {
  const download: Step[] = [open("/files"), { download: { link: "Raporu indir", name: "report" } }];
  const first = await runTask(session, download);
  const second = await runTask(session, download);
  assert.match(String(first.data?.report), /rapor\.csv \(7 bytes\)$/, first.reason);
  const path = String(first.data!.report).replace(/ \(7 bytes\)$/, "");
  assert.equal(await readFile(path, "utf8"), "ad,adet");
  assert.notEqual(second.data!.report, first.data!.report);
  assert.equal((await readdir(join(directory, "downloads"))).length, 2);
  assert.equal(basename(path), "rapor.csv");
  const none = await runTask(session, [open("/files"), { download: { button: "Boş düğme", name: "report" } }]);
  assert.match(none.reason!, /No download started/);
});

test("fakes a server response, only for the job that asked", async () => {
  const mocked = await runTask(session, [{ mock: { url: "*/api/stock*", status: 503, body: "bakım" } }, open("/stock"), stockShows("503 bakım")]);
  assert.equal(mocked.status, "done", mocked.reason);
  assert.match(mocked.errors!.join(), /GET \/api\/stock returned 503/);
  const ordinary = await runTask(session, [open("/stock"), stockShows("200 gerçek stok")]);
  assert.equal(ordinary.status, "done", ordinary.reason);
});

test("goes offline and comes back, and slows the network down", async () => {
  const { status, reason } = await runTask(session, [
    open("/stock"), stockShows("gerçek stok"),
    { network: "offline" }, { click: { button: "Yenile" } }, stockShows("bağlantı yok"),
    { network: "online" }, { click: { button: "Yenile" } }, stockShows("gerçek stok"),
  ]);
  assert.equal(status, "done", reason);
  const startedAt = Date.now();
  await runTask(session, [{ network: "slow" }, open("/confirmation")]);
  assert.ok(Date.now() - startedAt >= 700);
});

test("finds accessibility problems and measures speed", async () => {
  const { data } = await runTask(session, [open("/messy"), { check: "accessibility" }, { check: "speed" }]);
  const problems = data!.accessibility as string[];
  assert.equal(problems.length, 6, problems.join("\n"));
  for (const expected of [/no language/, /no title/, /<button>/, /name="q"/, /without alt/, /Atlanan başlık/]) assert.ok(problems.some((problem) => expected.test(problem)), String(expected));
  assert.match(String(data!.speed), /Server response: \d+ ms.*Loaded: \d+ ms.*requests/);
  const clean = await runTask(session, [open("/confirmation"), { check: "accessibility" }]);
  assert.equal(clean.data!.accessibility, "No problems found");
});

test("notices when the look changes and accepts an intended change", async () => {
  const look = (color: string, update?: boolean): Step[] => [open(`/look?color=${color}`), { compare: { name: "kutu", ...(update && { update }) } }];
  assert.equal((await runTask(session, look("red"))).data!.kutu, "saved as the reference");
  assert.equal((await runTask(session, look("red"))).data!.kutu, "same as the reference");
  assert.match((await runTask(session, look("blue"))).reason!, /"kutu" looks different: \d\.\d+% of the screen changed at x \d+-\d+, y \d+-\d+, around <div/);
  assert.equal((await runTask(session, look("blue", true))).data!.kutu, "saved as the reference");
  assert.equal((await runTask(session, look("blue"))).status, "done");
});
