import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { parseCsv } from "../src/shared/csv.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

const TURKISH_LETTERS: Record<string, number> = { ı: 0xfd, ş: 0xfe, Ş: 0xde, ö: 0xf6, ğ: 0xf0, İ: 0xdd };
const encodeLikeExcel = (text: string) => Buffer.from([...text].map((letter) => TURKISH_LETTERS[letter] ?? letter.charCodeAt(0)));

let site: FixtureSite;
let browser: Browser;
let session: Session;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-bulk-"));
  const settings = settingsSchema.parse({ timing: { elementTimeoutMs: 2_000, waitTimeoutMs: 1_500 }, files: { uploadDirectory: directory }, data: { directory: join(directory, "data") } });
  [site, browser] = await Promise.all([startFixtureSite(), Browser.launch(settings)]);
  session = await browser.openSession();
});
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const fillEveryRow = (options = {}): Step[] => [{ repeat: {
  from: "müşteriler.csv",
  ...options,
  steps: [{ goto: `${site.url}/form` }, { type: { field: "Ad", text: "{{Müşteri Adı}}" } }, { click: { button: "Gönder" } }, { wait: { text: '"name":"{{Beklenen}}"' } }, { read: { name: "yanıt", selector: "#submitted" } }],
} }];

test("reads CSV files as spreadsheets write them", () => {
  assert.deepEqual(parseCsv('\uFEFFa;b\r\n"1;2";"de ""x"""\r\n;\r\n3'), [{ a: "1;2", b: 'de "x"' }, { a: "3", b: "" }]);
  assert.deepEqual(parseCsv("a,b\n1,2"), [{ a: "1", b: "2" }]);
});

test("does the steps for every row without showing the rows to the agent", async () => {
  await writeFile(join(directory, "müşteriler.csv"), encodeLikeExcel("Müşteri Adı;Beklenen;Parola\r\nAyşe Işık;Ayşe Işık;gizli1\r\nÖmer;Başka;gizli2\r\nİnci;İnci;gizli3\r\n".replaceAll("ü", "\u00fc").replaceAll("Ö", "\u00d6").replaceAll("ç", "\u00e7")));
  const report = await runTask(session, fillEveryRow());
  assert.equal(report.status, "stopped");
  const [{ passed, total, failed, results }] = report.attempts!;
  assert.deepEqual([passed, total, failed!.map(({ attempt }) => attempt)], [2, 3, [2]]);
  assert.doesNotMatch(JSON.stringify(report.attempts), /Ayşe|İnci|gizli/);
  const rows = parseCsv(await readFile(results!, "utf8"));
  assert.deepEqual(rows.map((row) => row["tekmil result"] === "done"), [true, false, true]);
  assert.match(rows[0]["yanıt"], /Ayşe Işık/);
  assert.equal("Parola" in rows[0], false);
});

test("repeats only the chosen rows", async () => {
  const [{ total, passed }] = (await runTask(session, fillEveryRow({ only: [1, 3] }))).attempts!;
  assert.deepEqual([total, passed], [2, 2]);
  assert.match((await runTask(session, fillEveryRow({ only: [9] }))).reason!, /There are only 3 attempts/);
});

test("says what is wrong with the file before it starts", async () => {
  await writeFile(join(directory, "eksik.csv"), "Ad\nAda\n");
  const missing = await runTask(session, fillEveryRow({ from: "eksik.csv" }));
  assert.match(missing.reason!, /has no column "Müşteri Adı", "Beklenen"/);
  assert.deepEqual(missing.candidates, ["Ad"]);
  assert.match((await runTask(session, fillEveryRow({ from: "../dışarı.csv" }))).reason!, /upload folder/);
  assert.match((await runTask(session, fillEveryRow({ from: "liste.txt" }))).reason!, /takes a .csv or .xlsx/);
});

test("runs a saved job with other values each time and never saves the values", async () => {
  const jobs = join(directory, "jobs");
  const configuration = join(directory, "tekmil.config.json");
  await writeFile(configuration, JSON.stringify({ jobs: { directory: jobs } }));
  const mcp = await connectMcpClient(configuration);
  try {
    const steps = [{ goto: `${site.url}/form` }, { type: { field: "Ad", text: "{{kişi}}" } }, { click: { button: "Gönder" } }, { wait: { text: "{{kişi}}" } }];
    assert.match((await mcp.call("run", { steps, inputs: { kişi: "Ada" }, saveAs: "başvuru" })).text, /^done/);
    assert.doesNotMatch(await readFile(join(jobs, (await readdir(jobs))[0]), "utf8"), /Ada/);
    assert.match((await mcp.call("run", { saved: "başvuru", inputs: { kişi: "Cem" } })).text, /^done/);
    assert.match((await mcp.call("run", { saved: "başvuru" })).text, /Give `inputs` for: kişi/);
  } finally {
    await mcp.close();
  }
});
