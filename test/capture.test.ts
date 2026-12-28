import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { NamedKey } from "../src/browser/keyboard.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { removeSecretParameters } from "../src/shared/mask.js";
import { sleep } from "../src/shared/time.js";
import { RunControl } from "../src/tasks/run-control.js";
import { SavedJobs } from "../src/tasks/saved-jobs.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { describeStep } from "../src/timeline/step-label.js";
import { startCaptureSite, type CaptureSite } from "./support/capture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

const PASSWORD = "cok-gizli-42";

let directory: string;
let site: CaptureSite;
let browser: Browser;
let session: Session;
let jobs: SavedJobs;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-capture-"));
  jobs = new SavedJobs({ directory, defaultPermission: "run", repair: true, historyDays: 30, permissions: {} });
  [site, browser] = await Promise.all([startCaptureSite(), Browser.launch(settingsSchema.parse({ jobs: { directory } }))]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const evaluate = (expression: string) => session["evaluate"](expression);
const type = (text: string) => session.remote.apply({ text });
const press = async (...keys: NamedKey[]) => { for (const key of keys) await session.remote.apply({ key }); };

async function click(selector: string, index = 0): Promise<void> {
  const point = await evaluate(`(() => { const box = document.querySelectorAll(${JSON.stringify(selector)})[${index}].getBoundingClientRect(); return { x: (box.x + box.width / 2) / innerWidth, y: (box.y + box.height / 2) / innerHeight }; })()`);
  await session.remote.apply({ click: point });
}

async function capture(path: string, saveAs: string, act: () => Promise<void>, before: Step[] = []) {
  const steps: Step[] = [{ goto: site.url + path }, ...before, { capture: { saveAs } }];
  const control = new RunControl(steps.length, settingsSchema.parse({}).control);
  const running = runTask(session, steps, undefined, control);
  while (control.progress.phase === "running") await sleep(20);
  control.noteViewer();
  control.noteIntervention(true);
  try {
    await act();
  } finally {
    control.apply({ action: "answer", text: "" });
  }
  const report = await running;
  return { report, lines: (report.data?.[saveAs] ?? []) as string[] };
}

async function replay(name: string) {
  await session.close();
  session = await browser.openSession();
  return runTask(session, await jobs.load(name));
}

test("turns a flow across pages into a job that replays", async () => {
  const { report, lines } = await capture("/form", "form", async () => {
    await click("input[name=name]");
    await type("Al");
    await press("Backspace");
    await type("yşe");
    await click("textarea");
    await type("ilk");
    await press("Enter");
    await type("ikinci");
    await click("select");
    await press("Escape", "ArrowDown", "ArrowDown");
    await click("input[type=checkbox]");
    await click("form button");
    await session.settle();
    await click("a");
    await session.settle();
  });
  assert.equal(report.status, "done", report.reason);
  assert.deepEqual((await jobs.load("form")).filter((step) => !("press" in step)), [
    { goto: `${site.url}/form` },
    { type: { field: "Ad", text: "Ayşe" } },
    { type: { field: "Not", text: "ilk\nikinci" } },
    { select: { field: "Şehir", option: "İzmir" } },
    { click: { field: "Onaylıyorum" } },
    { click: { button: "Gönder" } },
    { click: { link: "Devam" } },
  ]);
  assert.match(lines[0], /^\d steps saved as the job "form"$/);
  assert.ok(lines.includes("Click “Devam”"));
  const again = await replay("form");
  assert.deepEqual([again.status, again.url], ["done", `${site.url}/other`], again.reason);
  await evaluate("history.back()");
  await session.settle();
  assert.match(await evaluate("values.textContent"), /name=Ayşe&note=ilk\s+ikinci&city=İzmir&consent=on/);
});

test("never stores a password, even when it is shown, and asks for it on replay", async () => {
  const { report, lines } = await capture("/login", "login", async () => {
    await click("[name=user]");
    await type("ali");
    await press("Tab");
    await type("cok-gizli");
    await click("[type=button]");
    await click("#secret");
    await press("End");
    await type("-42");
    await click("#key");
    await type("sk-abcdefghijklmnopqrst");
    await press("Enter");
    await session.settle();
  });
  assert.equal(report.status, "done", report.reason);
  const stored = await readFile(join(directory, "login.json"), "utf8");
  for (const text of [stored, JSON.stringify(report)]) assert.doesNotMatch(text, /gizli|-42|sk-/);
  const steps = await jobs.load("login");
  assert.deepEqual(steps.filter((step) => "type" in step), [
    { type: { field: "Kullanıcı", text: "ali" } },
    { type: { field: "Parola" } },
    { type: { field: "Parola" } },
    { type: { field: "API anahtarı" } },
  ]);
  assert.ok(lines.some((line) => line.startsWith('not stored: the value of "Parola"')));
  const again = await replay("login");
  assert.equal(again.status, "input");
  assert.match(again.reason!, /needs a value: "Parola"$/);
  const rest = await runTask(session, [{ type: { field: "Parola", text: PASSWORD } }, { click: { button: "Gir" } }, { wait: { text: "Alındı" } }]);
  assert.equal(rest.status, "done", rest.reason);
});

test("numbers equal names and reports what it cannot record", async () => {
  const { lines } = await capture("/list", "list", async () => {
    await click("li button", 1);
    await click("li button", 0);
    await click("#unnamed");
    await click("#search");
    await type("defter");
    await press("Enter");
    await click("iframe");
    await type("kayıp");
  });
  assert.deepEqual(await jobs.load("list"), [
    { goto: `${site.url}/list` },
    { click: { button: "Sil", nth: 2 } },
    { click: { button: "Sil", nth: 1 } },
    { type: { field: "Ara", text: "defter" } },
    { press: "Enter" },
  ]);
  assert.ok(lines.includes('not recorded: click on <button id="unnamed">, which has no usable name'), lines.join("\n"));
  assert.ok(lines.some((line) => /^not recorded: anything done inside the iframe "Kart kutusu"/.test(line)), lines.join("\n"));
  assert.equal((await replay("list")).status, "done");
  assert.equal(await evaluate("state.textContent"), "iki bir aranan defter ");
});

test("reports an iframe of another site", async () => {
  const { report } = await capture("/outside", "outside", () => click("iframe"));
  assert.equal(report.status, "handover");
  assert.match(report.reason!, /nothing that could be recorded/);
  assert.match(report.candidates!.join(), /iframe "Dış kutu"/);
  await assert.rejects(jobs.load("outside"), /No saved job/);
});

test("tells sending with Enter from a line break", async () => {
  await capture("/chat", "chat", async () => {
    await click("textarea");
    await type("selam");
    await press("Enter");
    await type("nasılsın");
    await press("Enter");
  });
  assert.deepEqual((await jobs.load("chat")).slice(1), [
    { type: { field: "Mesaj", text: "selam" } },
    { press: "Enter" },
    { type: { field: "Mesaj", text: "nasılsın" } },
    { press: "Enter" },
  ]);
  assert.equal((await replay("chat")).status, "done");
  assert.equal(await evaluate("sent.textContent"), "selam | nasılsın | ");
});

test("keeps the back button, keyboard clicks and equal fields of different pages, but not a refused submit", async () => {
  const { lines } = await capture("/form", "back", async () => {
    await click("form button");
    await click("[name=name]");
    await type("Ali");
    await press("Tab", "Tab", "Tab", "Space", "Tab", "Space");
    await session.settle();
    await click("[name=again]");
    await type("Veli");
    await session.remote.apply({ back: true });
    await session.settle();
  });
  const steps = await jobs.load("back");
  assert.deepEqual(steps.filter((step) => !("press" in step)), [
    { goto: `${site.url}/form` },
    { type: { field: "Ad", text: "Ali" } },
    { click: { field: "Onaylıyorum" } },
    { click: { button: "Gönder" } },
    { type: { field: "Ad", text: "Veli" } },
    { goto: `${site.url}/form` },
  ]);
  assert.ok(!steps.some((step) => "press" in step && step.press === "Space"));
  assert.ok(lines.some((line) => /not recorded: click on <button> "Gönder" while required fields were empty: Ad/.test(line)), lines.join("\n"));
  const again = await replay("back");
  assert.equal(again.status, "done", again.reason);
});

test("records only during the step, and each action once when recording again on the same page", async () => {
  await capture("/list", "first", () => click("li button", 0), [{ click: { button: "Sil", nth: 2 } }]);
  await click("li button", 1);
  const steps: Step[] = [{ capture: { saveAs: "second" } }];
  const control = new RunControl(1, settingsSchema.parse({}).control);
  const running = runTask(session, steps, undefined, control);
  while (control.progress.phase === "running") await sleep(20);
  await click("li button", 0);
  control.apply({ action: "answer", text: "" });
  assert.equal((await running).status, "done");
  for (const name of ["first", "second"]) assert.deepEqual((await jobs.load(name)).slice(1), [{ click: { button: "Sil", nth: 1 } }]);
});

test("saves nothing when the user ends the run", async () => {
  const steps: Step[] = [{ goto: `${site.url}/list` }, { capture: { saveAs: "ended", message: "Göster" } }];
  const control = new RunControl(2, settingsSchema.parse({}).control);
  const running = runTask(session, steps, undefined, control);
  while (control.progress.phase === "running") await sleep(20);
  assert.deepEqual(control.progress.question, { text: "Göster", wantsAnswer: false });
  await click("li button", 0);
  control.apply({ action: "stop" });
  assert.equal((await running).user!.stopped, true);
  await assert.rejects(jobs.load("ended"), /No saved job/);
  assert.equal((await runTask(await browser.openSession(), [{ capture: { saveAs: "ended" } }])).reason, "Step 1: Open a page with `goto` before `capture`");
});

test("records through the live view tools and replays with `saved`", async () => {
  const settingsPath = join(directory, "settings.config");
  await writeFile(settingsPath, JSON.stringify({ jobs: { directory } }));
  const mcp = await connectMcpClient(settingsPath);
  try {
    const steps = [{ goto: `${site.url}/list` }, { capture: { saveAs: "canlı" } }];
    const running = mcp.call("run", { steps });
    const progress = async () => ((await mcp.client.callTool({ name: "run_progress", arguments: { steps } })).structuredContent as any).progress;
    while ((await progress())?.phase !== "asking") await sleep(50);
    await mcp.call("live_input", { input: { key: "Tab" } });
    await mcp.call("live_input", { input: { key: "Tab" } });
    await mcp.call("live_input", { input: { key: "Enter" } });
    await mcp.call("run_control", { steps, command: { action: "answer", text: "" } });
    const { text } = await running;
    assert.match(text, /^done 2\/2\nuser {"operatedBrowser":true}\n[^]*4 steps saved as the job/);
    assert.match((await mcp.call("run", { saved: "canlı" })).text, /^done 4\/4/);
  } finally {
    await mcp.close();
  }
});

test("labels the step in both languages and drops secrets from addresses", () => {
  const step: Step = { capture: { saveAs: "giris" } };
  assert.equal(describeStep(step, "tr"), "Yaptıklarını “giris” işi olarak kaydet");
  assert.equal(describeStep(step, "en"), "Record what you do as the job “giris”");
  assert.equal(removeSecretParameters("https://ali:veli@a.b/c?x=1&access_token=abc#son"), "https://a.b/c?x=1#son");
});
