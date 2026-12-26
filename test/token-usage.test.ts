import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { TIMELINE_RESULT_KEY } from "../src/mcp/timeline-controller.js";
import { TokenMeter } from "../src/mcp/token-usage.js";
import type { Step } from "../src/tasks/steps.js";
import type { TimelineResult } from "../src/timeline/timeline-app.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

type McpConnection = Awaited<ReturnType<typeof connectMcpClient>>;

const page = { url: "https://example.com/", title: "Örnek", view: "x".repeat(400) };
const open = { step: { goto: page.url }, page };
const press = { step: { click: { button: "İleri" } }, page };
const exchange = { request: { steps: [] }, response: "y".repeat(188) };

let site: FixtureSite;
let orderSteps: Step[];
let brokenSteps: Step[];

before(async () => {
  site = await startFixtureSite();
  orderSteps = [
    { goto: `${site.url}/list` },
    { click: { link: "Kırmızı defter 5" } },
    { type: { field: "Adet", text: "3" } },
    { click: { button: "Sepete ekle" } },
    { click: { link: "Siparişi tamamla" } },
    { read: { name: "order", text: "Sipariş no" } },
  ];
  brokenSteps = orderSteps.with(3, { click: { button: "Yanlış düğme" } });
});
after(() => site?.close());

async function withClient<T>(job: (mcp: McpConnection) => Promise<T>, settingsPath?: string): Promise<T> {
  const mcp = await connectMcpClient(settingsPath);
  try {
    return await job(mcp);
  } finally {
    await mcp.close();
  }
}

async function run({ client }: McpConnection, steps: Step[], options: { includeView?: boolean; continues?: boolean } = {}) {
  const result = await client.callTool({ name: "run", arguments: { steps, ...options } });
  const [{ text }] = result.content as { text: string }[];
  return { text, ...(result._meta![TIMELINE_RESULT_KEY] as TimelineResult) };
}

const measureStepByStep = () => withClient(async (mcp) => {
  let characters = 0;
  for (const step of orderSteps) {
    const { text } = await run(mcp, [step], { includeView: true });
    characters += JSON.stringify({ steps: [step], includeView: true }).length + text.length;
  }
  return Math.round(characters / 4);
});

test("compares the real exchange with one page view per step and adds up the session", () => {
  const meter = new TokenMeter();
  const first = meter.addRun(exchange, [open, press], { isDone: true });
  assert.equal(first.job.tekmil, 50);
  assert.ok(first.job.stepByStep > 200 && first.job.stepByStep < 400);
  const second = meter.addRun(exchange, [open, press], { isDone: true });
  assert.deepEqual(second.job, first.job);
  assert.equal(second.total.tekmil, 100);
});

test("retries belong to one job, and repeated steps are not credited twice", () => {
  const meter = new TokenMeter();
  const failed = meter.addRun(exchange, [open, press], { isDone: false });
  meter.addLook({ request: {}, response: "z".repeat(398) });
  const retried = meter.addRun(exchange, [open, press], { isDone: true });
  assert.deepEqual(retried.job, { tekmil: 200, stepByStep: failed.job.stepByStep, runs: 2 });
  assert.equal(meter.addRun(exchange, [open], { isDone: true }).job.runs, 1);
});

test("the same step repeated on purpose within one run counts every time", () => {
  const once = new TokenMeter().addRun(exchange, [press], { isDone: true }).job.stepByStep;
  const thrice = new TokenMeter().addRun(exchange, [press, press, press], { isDone: true }).job.stepByStep;
  assert.ok(Math.abs(thrice - once * 3) <= 2);
});

test("a run that failed at once shows a loss instead of a saving", () => {
  const { job, total } = new TokenMeter().addRun(exchange, [], { isDone: false });
  assert.deepEqual([job.stepByStep, total.tekmil - total.stepByStep], [0, 50]);
});

test("after an error, both ways of carrying on finish the work and match a real step-by-step run", async () => {
  const [baseline, resumed, restarted] = await Promise.all([
    measureStepByStep(),
    withClient(async (mcp) => {
      const failed = await run(mcp, brokenSteps);
      await mcp.call("look");
      return { failed, retried: await run(mcp, orderSteps.slice(3)) };
    }),
    withClient(async (mcp) => ({ failed: await run(mcp, brokenSteps), retried: await run(mcp, orderSteps) })),
  ]);
  for (const { failed, retried } of [resumed, restarted]) {
    assert.match(failed.text, /^stopped 3\/6\n/);
    assert.match(retried.text, /^done (3\/3|6\/6)\n[^]*1042/);
    assert.equal(retried.usage.job.runs, 2);
    assert.ok(retried.usage.job.tekmil > failed.usage.job.tekmil);
    const { stepByStep } = retried.usage.job;
    assert.ok(stepByStep <= baseline * 1.02 && stepByStep >= baseline * 0.9, `${stepByStep} against ${baseline}`);
  }
});

test("reports a browser that cannot start and closes the run", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tekmil-usage-"));
  const settingsPath = join(directory, "config.json");
  try {
    await writeFile(settingsPath, JSON.stringify({ browser: { executablePath: join(directory, "missing.exe") } }));
    const { text, progress } = await withClient((mcp) => run(mcp, orderSteps), settingsPath);
    assert.match(text, /^stopped 0\/6\n/);
    assert.equal(progress.phase, "finished");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("steps added on the way join the same job, while unrelated work starts a new one", async () => {
  await withClient(async (mcp) => {
    const failed = await run(mcp, brokenSteps);
    const added = await run(mcp, [{ read: { name: "price", text: "Fiyat" } }]);
    await mcp.call("look");
    const resumed = await run(mcp, orderSteps.slice(3), { continues: true });
    const unrelated = await run(mcp, [{ goto: `${site.url}/search` }]);
    const usages = [failed, added, resumed, unrelated].map(({ usage }) => usage);
    assert.deepEqual(usages.map(({ job }) => job.runs), [1, 2, 3, 1]);
    assert.ok(usages[0].job.stepByStep < usages[1].job.stepByStep && usages[1].job.stepByStep < usages[2].job.stepByStep);
    assert.ok(Math.abs(usages[3].total.tekmil - usages[2].job.tekmil - usages[3].job.tekmil) <= 1);
    assert.match(resumed.text, /1042/);
  });
});
