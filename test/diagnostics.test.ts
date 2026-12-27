import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { maskSecrets } from "../src/shared/mask.js";
import { compareErrors } from "../src/tasks/diagnostics.js";
import { RunControl } from "../src/tasks/run-control.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startBrokenSite } from "./support/broken-site.js";

const settings = settingsSchema.parse({});
const { cases } = await startBrokenSite().then((sample) => (sample.close(), sample));

let site: Awaited<ReturnType<typeof startBrokenSite>>;
let browser: Browser;
let session: Session;

before(async () => {
  [site, browser] = await Promise.all([startBrokenSite(), Browser.launch(settings)]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

async function run(steps: Step[], previous?: RunControl) {
  const control = new RunControl(steps.length, settings.control, { previousErrors: previous?.errors });
  return { report: await runTask(session, steps, undefined, control), control };
}

cases.forEach(({ name }, index) => test(`finds the step and the cause: ${name}`, async () => {
  const { steps, step, cause, location } = site.cases[index];
  const { report, control } = await run(steps);
  const found = report.errors?.find((error) => cause.test(error));
  assert.ok(found, `${report.reason ?? ""} ${JSON.stringify(report.errors)}`);
  assert.match(found, new RegExp(`^#\\d+ step ${step}: `));
  if (location) assert.match(found, location);
  assert.ok(!JSON.stringify([report.errors, control.errors]).includes(site.secret));
}));

test("a healthy page adds nothing to the report", async () => {
  const { report } = await run(site.press("/healthy"));
  assert.deepEqual([report.status, report.errors, report.sinceLastRun], ["done", undefined, undefined]);
});

test("keeps the response for whoever asks", async () => {
  const { control } = await run(site.press("/server-error"));
  assert.match(control.errors[0].details, /Response: .*stok kolonu yok/);
});

test("merges repeated errors", async () => {
  const { report } = await run(site.press("/type-error", { click: { button: "Dene" } }, { click: { button: "Dene" } }));
  assert.equal(report.errors!.length, 1);
  assert.match(report.errors![0], /×3$/);
});

test("says what a fix changed when the same steps run again", async () => {
  const steps = site.press("/fixable");
  const broken = await run(steps);
  const unchanged = await run(steps, broken.control);
  assert.deepEqual(unchanged.report.sinceLastRun, { fixed: 0, remaining: 1, new: 0 });
  site.fix();
  const fixed = await run(steps, unchanged.control);
  assert.deepEqual([fixed.report.sinceLastRun, fixed.report.errors], [{ fixed: 1, remaining: 0, new: 0 }, undefined]);
});

test("does not call an error fixed when the run never got that far", () => {
  const error = { step: 2, text: "TypeError: x", count: 1, details: "" };
  assert.deepEqual(compareErrors([error], [], ["done", "failed", "waiting"]), { fixed: 0, remaining: 0, new: 0, notReached: 1 });
});

test("hides secrets and leaves ordinary text alone", () => {
  assert.equal(maskSecrets("Authorization: Bearer abcdef123456"), "Authorization: Bearer [hidden]");
  assert.equal(maskSecrets('{"api_key":"abc","city":"Ankara"}'), '{"api_key":[hidden],"city":"Ankara"}');
  assert.equal(maskSecrets("?access_token=abc&page=2"), "?access_token=[hidden]&page=2");
  assert.equal(maskSecrets("Cannot read properties of undefined (reading 'total')"), "Cannot read properties of undefined (reading 'total')");
  assert.equal(maskSecrets("SyntaxError: Unexpected token '<'"), "SyntaxError: Unexpected token '<'");
});
