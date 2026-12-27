import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { renderHtmlReport } from "../src/reporting/html-report.js";
import { createRecord, type RunRecord } from "../src/reporting/run-record.js";
import { RecordingAlbum } from "../src/tasks/recording.js";
import { RunControl } from "../src/tasks/run-control.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient, exampleSettingsPath } from "./support/mcp-client.js";

type Target = { send: (method: string, params?: object, timeoutMs?: number) => Promise<any> };
type Limits = Partial<ReturnType<typeof settingsSchema.parse>["recording"]>;

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const HOSTILE = "</script><img src=x onerror=document.title='kaçtı'><!--<script>";

let site: FixtureSite;
let directory: string;
let browser: Browser;
let reportServer: Server;
let reportHtml = "";
let requestedPaths: string[] = [];

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-recording-"));
  site = await startFixtureSite();
  browser = await Browser.launch(settingsSchema.parse({}));
  reportServer = createServer(({ url }, response) => {
    requestedPaths.push(url!);
    response.setHeader("content-type", "text/html").end(url === "/" ? reportHtml : "");
  });
  await new Promise<void>((resolve) => reportServer.listen(0, "127.0.0.1", resolve));
});
after(async () => {
  await browser?.close();
  site?.close();
  reportServer?.close();
  await rm(directory, { recursive: true, force: true });
});

const createAlbum = (limits: Limits = {}) => new RecordingAlbum({ ...settingsSchema.parse({}).recording, ...limits });
const targetOf = (session: Session) => (session as unknown as { target: Target }).target;
const evaluate = async (session: Session, expression: string) =>
  (await targetOf(session).send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;

async function withSession<T>(job: (session: Session) => Promise<T>): Promise<T> {
  const session = await browser.openSession();
  try {
    return await job(session);
  } finally {
    await session.close();
  }
}

async function record(session: Session, steps: Step[], album = createAlbum()): Promise<RunRecord> {
  const control = new RunControl(steps.length, settingsSchema.parse({}).control, { recording: album.open() });
  const report = await runTask(session, steps, undefined, control);
  return createRecord("kayıt", steps, control, report, "tr", session);
}

function openReport<T>(html: string, job: (session: Session) => Promise<T>): Promise<T> {
  reportHtml = html;
  requestedPaths = [];
  return withSession(async (session) => {
    await session.navigate(`http://127.0.0.1:${(reportServer.address() as AddressInfo).port}/`);
    return job(session);
  });
}

const describePictures = ({ recording }: RunRecord) =>
  recording!.pictures.map(({ step, index, attempt, state }) => [Object.keys(step)[0], index + 1, attempt, state]);

function runCli(...input: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...input], { cwd: directory, env: { ...process.env, TEKMIL_CONFIG: exampleSettingsPath } }, (error, stdout, stderr) => {
      resolve({ code: Number(error?.code ?? 0), output: stdout + stderr });
    });
  });
}

test("plays every step of a failed run in one safe file", async () => {
  const steps = [{ goto: `${site.url}/remote` }, { type: { field: "Alan", text: HOSTILE.slice(0, 39) } }, { wait: { text: HOSTILE, timeoutMs: 100 } }];
  await writeFile(join(directory, "is.json"), JSON.stringify(steps));
  const { code, output } = await runCli("is.json", "--html", "rapor.html", "--record");
  assert.equal(code, 1, output);
  const html = await readFile(join(directory, "rapor.html"), "utf8");
  assert.ok(!html.includes("<img src=x"));
  assert.match(html, /alt="Son ekran görüntüsü" src="data:image\/png/);
  await openReport(html, async (session) => {
    const read = () => evaluate(session, `[document.querySelector("output").textContent, document.querySelector("figcaption").textContent]`);
    const click = (selector: string) => evaluate(session, `document.querySelector('${selector}').click()`);
    assert.deepEqual((await read())[0], "1 / 3", html.replace(/[\w+/=]{200,}/g, ""));
    assert.match((await read())[1], /^✓ .*remote sayfasını açAdım 1$/);
    assert.equal(await evaluate(session, `document.querySelector('[data-move="-1"]').disabled`), true);
    await click('[data-move="1"]');
    assert.ok((await read())[1].includes("</script><img src=x"));
    const { width, height } = await evaluate(session, `(async () => { const image = document.querySelector(".recording img"); await image.decode(); return { width: image.naturalWidth, height: image.naturalHeight }; })()`);
    assert.equal(width, 960);
    assert.ok(height > 400 && height < 960, `${height}`);
    await click("[data-play]");
    await runTask(session, [{ wait: { text: "3 / 3" } }]);
    assert.match((await read())[1], /^✕ .*Adım 3$/);
    assert.equal(await evaluate(session, `document.querySelector("[data-play]").textContent`), "Oynat");
    assert.equal(await evaluate(session, "document.title"), "Tekmil test raporu");
    assert.deepEqual(requestedPaths.filter((path) => path !== "/favicon.ico"), ["/"]);
  });
});

test("records only the first attempts and the first failures of a repeat", async () => {
  const values = ["Sipariş", "alındı", "yok1", "yok2", "Sipariş", "yok3", "alındı"];
  const steps: Step[] = [{ goto: `${site.url}/confirmation` }, { repeat: { values, steps: [{ wait: { text: "{{value}}", timeoutMs: 50 } }] } }];
  await withSession(async (session) => {
    const result = await record(session, steps, createAlbum({ maxAttempts: 2 }));
    assert.deepEqual(describePictures(result), [["goto", 1, undefined, "done"], ["wait", 2, 1, "done"], ["wait", 2, 2, "done"], ["wait", 2, 3, "failed"], ["wait", 2, 4, "failed"]]);
    assert.match(renderHtmlReport([result], "tr"), /3 görüntü tekrar sınırı nedeniyle alınmadı/);
  });
});

test("keeps all recordings of a report under one size limit and says what is missing", async () => {
  await withSession(async (session) => {
    const steps: Step[] = [{ goto: `${site.url}/remote` }, { type: { field: "Alan", text: "bir" } }, { type: { field: "Alan", text: "iki" } }, { wait: { text: "yok", timeoutMs: 50 } }];
    const limit = 0.03;
    const album = createAlbum({ maxTotalMegabytes: limit });
    const records = [await record(session, steps, album), await record(session, steps, album), await record(session, steps, album)];
    const html = renderHtmlReport(records, "en");
    const images = [...html.matchAll(/"images":(\[[^\]]*\])/g)].flatMap(([, list]) => JSON.parse(list) as string[]);
    assert.ok(images.length > 0);
    assert.ok(images.join("").length <= limit * 1_000_000);
    assert.match(html, /pictures? left out because of the size limit/);
    assert.equal(describePictures(records[2]).at(-1)![3], "failed");
    const tiny = await record(session, steps, createAlbum({ maxTotalMegabytes: 0.0001 }));
    assert.match(renderHtmlReport([tiny], "tr"), /Bu kayıtta görüntü yok.*4 görüntü boyut sınırı/);
  });
});

test("survives a crashed page and tells that its picture is missing", async () => {
  await withSession(async (session) => {
    const opened = await record(session, [{ goto: `${site.url}/confirmation` }]);
    assert.equal(opened.report.status, "done");
    const crash = targetOf(session).send("Page.crash", {}, 500).catch(() => {});
    const crashed = await record(session, [{ wait: { text: "hiç yok" } }]);
    await crash;
    assert.match(crashed.report.reason!, /The page crashed/);
    assert.match(renderHtmlReport([crashed], "tr"), /1 görüntü sayfa yanıt vermediği için alınamadı/);
    const recovered = await record(session, [{ goto: `${site.url}/confirmation` }]);
    assert.deepEqual(describePictures(recovered), [["goto", 1, undefined, "done"]]);
  });
});

test("does not disturb the page and follows the phone screen", async () => {
  await withSession(async (session) => {
    const { report, recording } = await record(session, [{ screen: "phone" }, { goto: `${site.url}/gestures` }, { scroll: "bottom" }]);
    assert.equal(report.status, "done", report.reason);
    assert.equal(recording!.pictures.length, 2);
    const size = await evaluate(session, `(async () => { const image = new Image(); image.src = "data:image/jpeg;base64,${recording!.pictures[1].image}"; await image.decode(); return [image.naturalWidth, image.naturalHeight]; })()`);
    assert.deepEqual(size, [390, 844]);
    await evaluate(session, `window.resizes = 0; addEventListener("resize", () => resizes++); visualViewport.addEventListener("resize", () => resizes++); scrollTo(0, 300)`);
    await session.takePicture({ maxWidth: 200, quality: 60 });
    assert.deepEqual(await evaluate(session, "new Promise((resolve) => setTimeout(() => resolve([resizes, scrollY, innerWidth]), 200))"), [0, 300, 390]);
  });
});

test("records for the agent only on request and never in its own report", async () => {
  const settingsPath = join(directory, "config.json");
  await writeFile(settingsPath, JSON.stringify({ reports: { directory } }));
  const mcp = await connectMcpClient(settingsPath);
  const steps = [{ goto: `${site.url}/confirmation` }];
  try {
    const plain = await mcp.call("run", { steps, reportAs: "sade" });
    const recorded = await mcp.call("run", { steps, reportAs: "kayitli", record: true });
    const normalize = (text: string) => text.replace(/page_data_\w+/g, "page_data").replace("kayitli", "sade");
    assert.equal(normalize(recorded.text), normalize(plain.text));
    assert.doesNotMatch(await readFile(join(directory, "sade.html"), "utf8"), /recording|<script/);
    assert.match(await readFile(join(directory, "kayitli.html"), "utf8"), /<figure class="recording">/);
    const refused = await mcp.call("run", { steps, record: true });
    assert.ok(refused.failed);
    assert.match(refused.text, /`record` needs `reportAs`/);
  } finally {
    await mcp.close();
  }
});

test("explains that a recording needs the HTML report", async () => {
  await writeFile(join(directory, "bos.json"), JSON.stringify([{ goto: `${site.url}/confirmation` }]));
  const { code, output } = await runCli("bos.json", "--record");
  assert.equal(code, 2);
  assert.match(output, /--record needs --html/);
});
