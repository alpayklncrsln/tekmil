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
  return { text, ...(result._meta![TIMELINE_RESULT_KEY] as Required<TimelineResult>) };
}

const measureStepByStep = () => withClient(async (mcp) => {
  let characters = 0;
  for (const step of orderSteps) {
    await run(mcp, [step]);
    const { text } = await mcp.call("look");
    characters += JSON.stringify({ steps: [step], includeView: true }).length + text.length;
  }
  return Math.round(characters / 4);
});

test("adds up only the text that really went to the agent and back", () => {
  const meter = new TokenMeter();
  assert.deepEqual(meter.addRun(exchange, [], { isDone: true }), { job: 50, stepByStep: 0, runs: 1, session: 50 });
  assert.deepEqual(meter.addRun(exchange, [], { isDone: true }), { job: 50, stepByStep: 0, runs: 1, session: 100 });
});

test("estimates one page view for each step, and credits a repeated step only once", () => {
  const meter = new TokenMeter();
  const { stepByStep } = meter.addRun(exchange, [open, press], { isDone: false });
  assert.ok(stepByStep > 200 && stepByStep < 400);
  assert.equal(meter.addRun(exchange, [open, press], { isDone: true }).stepByStep, stepByStep);
  const thrice = new TokenMeter().addRun(exchange, [press, press, press], { isDone: true }).stepByStep;
  assert.ok(Math.abs(thrice - new TokenMeter().addRun(exchange, [press], { isDone: true }).stepByStep * 3) <= 2);
});

test("retries and looks belong to the job they were needed for", () => {
  const meter = new TokenMeter();
  meter.addRun(exchange, [], { isDone: false });
  meter.addLook({ request: {}, response: "z".repeat(398) });
  assert.deepEqual(meter.addRun(exchange, [], { isDone: true }), { job: 200, stepByStep: 0, runs: 2, session: 200 });
  assert.equal(meter.addRun(exchange, [], { isDone: true }).runs, 1);
});

test("the spending shown equals the text exchanged, also after an error", async () => {
  const baseline = await measureStepByStep();
  await withClient(async (mcp) => {
    const failed = await run(mcp, brokenSteps);
    const looked = await mcp.call("look");
    const retried = await run(mcp, orderSteps.slice(3));
    assert.match(failed.text, /^stopped 3\/6\n/);
    assert.match(retried.text, /^done 3\/3\n[^]*1042/);
    const characters = [{ steps: brokenSteps }, {}, { steps: orderSteps.slice(3) }].reduce((sum, request) => sum + JSON.stringify(request).length, 0) + failed.text.length + looked.text.length + retried.text.length;
    const { stepByStep, ...spent } = retried.usage;
    assert.ok(stepByStep <= baseline * 1.02 && stepByStep >= baseline * 0.9, `${stepByStep} against ${baseline}`);
    assert.deepEqual(spent, { job: Math.round(characters / 4), runs: 2, session: Math.round(characters / 4) });
  });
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
    assert.deepEqual(usages.map(({ runs }) => runs), [1, 2, 3, 1]);
    assert.ok(usages[0].job < usages[1].job && usages[1].job < usages[2].job);
    assert.ok(Math.abs(usages[3].session - usages[2].job - usages[3].job) <= 1);
    assert.match(resumed.text, /1042/);
  });
});
