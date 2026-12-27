import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { sleep } from "../src/shared/time.js";
import { RunControl } from "../src/tasks/run-control.js";
import { stepSchema, type Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startBrokenSite } from "./support/broken-site.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";

const settings = settingsSchema.parse({ timing: { elementTimeoutMs: 300 } });

let site: FixtureSite;
let browser: Browser;
let session: Session;

before(async () => {
  [site, browser] = await Promise.all([startFixtureSite(), Browser.launch(settings)]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

function start(steps: Step[]) {
  const control = new RunControl(steps.length, settings.control);
  return { control, report: runTask(session, steps, undefined, control) };
}

const say: Step = { click: { button: "Say" } };
const readClicks: Step = { read: { name: "clicks", selector: "#clicks" } };
const openRemote = (): Step => ({ goto: `${site.url}/remote` });

async function reachAttempt(control: RunControl, count: number): Promise<void> {
  while ((control.attemptGroups[0]?.passed ?? 0) < count) await sleep(10);
}

test("repeats steps the given number of times and waits in between", async () => {
  const startedAt = Date.now();
  const { status, attempts, data } = await start([openRemote(), { repeat: { times: 5, waitMs: 200, steps: [say as never] } }, readClicks]).report;
  assert.deepEqual([status, attempts], ["done", [{ step: 2, passed: 5, total: 5 }]]);
  assert.match(String(data!.clicks), /^tık 5/);
  assert.ok(Date.now() - startedAt >= 800);
});

test("tries every value and says which ones failed", async () => {
  const { status, reason, attempts } = await start([{
    repeat: {
      values: ["Mavi", "Mor", "Yeşil"],
      steps: [
        { goto: `${site.url}/search` },
        { type: { field: "Arama", text: "{{value}}" } },
        { click: { button: "Ara" } },
        { wait: { text: "{{value}} defter", timeoutMs: 300 } },
        { read: { name: "first", selector: "td" } },
      ],
    },
  }]).report;
  assert.deepEqual([status, reason], ["stopped", "Step 1: 1 of 3 attempts failed"]);
  const [{ passed, total, failed, data }] = attempts!;
  assert.deepEqual([passed, total, failed!.map(({ attempt, value }) => [attempt, value])], [2, 3, [[2, "Mor"]]]);
  assert.match(failed![0].reason, /^Step 4: Waited 300 ms/);
  assert.deepEqual(data!.map(({ attempt }) => attempt), [1, 3]);
  assert.match(String(data![0].first), /Mavi defter/);
});

test("fills several fields from one set of values", async () => {
  const { attempts, reason } = await start([{
    repeat: {
      values: [{ name: "Ali", topic: "Sipariş" }, { name: "Ayşe", topic: "İade" }],
      steps: [
        { goto: `${site.url}/form` },
        { type: { field: "Ad", text: "{{name}}" } },
        { select: { field: "Konu", option: "{{topic}}" } },
        { click: { button: "Gönder" } },
        { wait: { text: "\"name\":\"{{name}}\"" } },
      ],
    },
  }]).report;
  assert.deepEqual(attempts, [{ step: 1, passed: 2, total: 2 }], reason);
});

test("continues from the same attempt after a pause", async () => {
  const { control, report } = start([openRemote(), { repeat: { times: 6, waitMs: 150, steps: [say as never] } }, readClicks]);
  await reachAttempt(control, 2);
  control.apply({ action: "pause" });
  await sleep(500);
  const passedWhilePaused = control.attemptGroups[0].passed;
  assert.ok(passedWhilePaused < 6);
  control.apply({ action: "resume" });
  const { data, attempts } = await report;
  assert.equal(attempts![0].passed, 6);
  assert.match(String(data!.clicks), /^tık 6/);
});

test("stops and blocks in the middle of the attempts", async () => {
  const steps = (): Step[] => [openRemote(), { repeat: { times: 50, waitMs: 100, steps: [say as never] } }, readClicks];
  const stopped = start(steps());
  await reachAttempt(stopped.control, 2);
  stopped.control.apply({ action: "stop" });
  const stopReport = await stopped.report;
  assert.equal(stopReport.reason, "Step 2: Stopped by the user");
  assert.ok(stopReport.attempts![0].passed < 50);
  const blocked = start(steps());
  await reachAttempt(blocked.control, 2);
  blocked.control.apply({ action: "block", step: 1 });
  const blockReport = await blocked.report;
  assert.deepEqual([blockReport.status, blockReport.user], ["done", { blockedSteps: [2] }]);
});

test("ties a page error to the attempt that caused it", async () => {
  const broken = await startBrokenSite();
  try {
    const { errors } = await start([{
      repeat: { values: ["healthy", "type-error"], steps: [{ goto: `${broken.url}/{{value}}` }, { click: { button: "Dene" } }] },
    }]).report;
    assert.equal(errors!.length, 1);
    assert.match(errors![0], /^#1 step 1 attempt 2: .*TypeError/);
  } finally {
    broken.close();
  }
});

test("rejects a placeholder without a value, and nested questions", () => {
  const repeat = (input: object) => stepSchema.safeParse({ repeat: input }).success;
  const type = (text: string) => [{ type: { field: "Ad", text } }];
  assert.equal(repeat({ values: ["a"], steps: type("{{value}} {{attempt}}") }), true);
  assert.equal(repeat({ values: ["a"], steps: type("{{valeu}}") }), false);
  assert.equal(repeat({ values: [{ name: "a" }, { city: "b" }], steps: type("{{name}}") }), false);
  assert.equal(repeat({ times: 2, steps: type("{{value}}") }), false);
  assert.equal(repeat({ times: 2, values: ["a"], steps: type("x") }), false);
  assert.equal(repeat({ times: 2, steps: [{ ask: { question: "?" } }] }), false);
});
