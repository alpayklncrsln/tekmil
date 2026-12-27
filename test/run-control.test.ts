import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { sleep } from "../src/shared/time.js";
import { RunControl } from "../src/tasks/run-control.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";

const NEVER: Step = { wait: { text: "asla gelmez", timeoutMs: 20_000 } };
const CENTER = { x: 0.5, y: 0.5 };

let site: FixtureSite;
let browser: Browser;
let session: Session;

before(async () => {
  site = await startFixtureSite();
  browser = await Browser.launch(settingsSchema.parse({}));
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

function start(steps: Step[], limits: Partial<ReturnType<typeof settingsSchema.parse>["control"]> = {}) {
  const control = new RunControl(steps.length, { ...settingsSchema.parse({}).control, ...limits });
  const report = runTask(session, steps, undefined, control);
  const reach = async (index: number, state = "active") => {
    while (control.progress.states[index] !== state) await sleep(20);
    await sleep(150);
  };
  return { control, report, reach };
}

const readClicks: Step = { read: { name: "clicks", selector: "#clicks" } };

test("stops in the middle of a step and leaves the rest undone", async () => {
  const { control, report, reach } = start([{ goto: `${site.url}/remote` }, NEVER, { click: { button: "Say" } }]);
  await reach(1);
  const stoppedAt = Date.now();
  control.apply({ action: "stop" });
  const { status, progress, reason, user, view } = await report;
  assert.ok(Date.now() - stoppedAt < 3_000);
  assert.deepEqual([status, progress, reason, user], ["stopped", "1/3", "Step 2: Stopped by the user", { stopped: true }]);
  assert.doesNotMatch(view!, /tık/);
});

test("stops a page that is still loading", async () => {
  const { control, report, reach } = start([{ goto: `${site.url}/slow` }]);
  await reach(0);
  const stoppedAt = Date.now();
  control.apply({ action: "stop" });
  assert.equal((await report).reason, "Step 1: Stopped by the user");
  assert.ok(Date.now() - stoppedAt < 5_000);
});

test("pausing holds back a click that is still looking for its target, then does it once", async () => {
  const { control, report, reach } = start([
    { goto: `${site.url}/remote` },
    { click: { button: "Beklet" } },
    { click: { button: "Geciken" } },
    readClicks,
  ]);
  await reach(2);
  control.apply({ action: "pause" });
  await sleep(1_200);
  assert.deepEqual(control.progress.states, ["done", "done", "active", "waiting"]);
  control.noteViewer();
  control.apply({ action: "resume" });
  const { status, data, reason } = await report;
  assert.equal(status, "done", reason);
  assert.equal(data!.clicks, "tık 1");
});

test("skips blocked steps, even the one in progress", async () => {
  const { control, report, reach } = start([{ goto: `${site.url}/remote` }, NEVER, { click: { button: "Say" } }, { read: { name: "title", selector: "#area" } }]);
  await reach(1);
  control.apply({ action: "block", step: 3 });
  control.apply({ action: "block", step: 2 });
  control.apply({ action: "allow", step: 2 });
  control.apply({ action: "block", step: 1 });
  const { status, progress, user } = await report;
  assert.deepEqual([status, progress, user], ["done", "2/4", { blockedSteps: [2, 4] }]);
});

test("hands the page back to the agent after the user steps in and continues", async () => {
  const { control, report, reach } = start([{ goto: `${site.url}/remote` }, NEVER, { click: { button: "Say" } }, readClicks]);
  await reach(1);
  control.noteIntervention(true);
  assert.equal(control.progress.phase, "paused");
  await session.remote.apply({ click: CENTER });
  await session.remote.apply({ text: "ığü" });
  await session.remote.apply({ key: "Backspace" });
  await session.remote.apply({ key: "Enter" });
  control.apply({ action: "resume" });
  const { status, progress, reason, user, view } = await report;
  assert.deepEqual([status, progress, user], ["handover", "1/4", { operatedBrowser: true }]);
  assert.equal(reason, "Step 2: The user changed the page and handed control back");
  assert.match(view!, /Alan = "ığ"/);
  assert.deepEqual(control.progress.states, ["done", "waiting", "waiting", "waiting"]);
});

test("notices the user's change even when they continue at once", async () => {
  const { control, report, reach } = start([{ goto: `${site.url}/remote` }, NEVER, readClicks]);
  await reach(1);
  control.noteIntervention(true);
  control.apply({ action: "resume" });
  const { status, reason } = await report;
  assert.deepEqual([status, reason], ["handover", "Step 2: The user changed the page and handed control back"]);
});

test("scrolling pauses the run without changing its plan", async () => {
  const { control, report, reach } = start([{ goto: `${site.url}/remote` }, { click: { button: "Beklet" } }, { click: { button: "Geciken" } }, readClicks]);
  await reach(2);
  control.noteIntervention(false);
  assert.equal(control.progress.phase, "paused");
  await sleep(1_200);
  control.apply({ action: "resume" });
  assert.equal((await report).status, "done");
});

test("a step that fails because of what the user did during a question is handed over", async () => {
  const { control, report, reach } = start([{ goto: `${site.url}/remote` }, { ask: { question: "Hazır mı?" } }, { click: { button: "Olmayan düğme" } }]);
  await reach(1);
  control.noteIntervention(true);
  control.apply({ action: "answer", text: "" });
  const { status, progress } = await report;
  assert.deepEqual([status, progress], ["handover", "2/3"]);
});

test("scrolls and captures the live page", async () => {
  await runTask(session, [{ goto: `${site.url}/remote` }]);
  const before = (await session.remote.capture())!;
  await session.remote.apply({ scroll: { x: 0.1, y: 0.9, deltaY: 600 } });
  await sleep(500);
  const after = (await session.remote.capture())!;
  assert.equal(before.url, `${site.url}/remote`);
  assert.equal(Buffer.from(before.image, "base64").subarray(0, 2).toString("hex"), "ffd8");
  assert.notEqual(before.image, after.image);
});

test("asks the user and reports the answer", async () => {
  const { control, report, reach } = start([{ ask: { question: "Hangi renk?", name: "color" } }]);
  await reach(0);
  assert.deepEqual(control.progress.question, { text: "Hangi renk?", wantsAnswer: true });
  control.apply({ action: "answer", text: "mavi" });
  assert.deepEqual((await report).user, { answers: { color: "mavi" } });
});

test("does not wait for a user who is not watching", async () => {
  const { report } = start([{ ask: { question: "Orada mısın?" } }], { viewerTimeoutMs: 200 });
  assert.equal((await report).reason, "Step 1: Needs the user, but nobody has the live view open; open the address from `watch` for them");
});

test("slows down while someone is watching, so a step can be stopped before it acts", async () => {
  const { control, report, reach } = start([{ goto: `${site.url}/remote` }, { click: { button: "Say" } }], { watchedStepDelayMs: 1_000 });
  const watching = setInterval(() => control.noteViewer(), 100);
  control.noteViewer();
  await reach(1);
  control.apply({ action: "stop" });
  clearInterval(watching);
  const { progress, view } = await report;
  assert.equal(progress, "1/2");
  assert.doesNotMatch(view!, /tık/);
});

test("the speed changes how long a watched step is held", async () => {
  const timeRun = async (speed: number) => {
    const { control, report } = start([{ goto: `${site.url}/remote` }], { watchedStepDelayMs: 1_000 });
    control.noteViewer();
    control.apply({ action: "speed", value: speed });
    const startedAt = Date.now();
    await report;
    return Date.now() - startedAt;
  };
  assert.ok((await timeRun(0.5)) - (await timeRun(5)) > 1_000);
});
