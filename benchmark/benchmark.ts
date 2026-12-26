import type { Step } from "../src/tasks/steps.js";
import { startFixtureSite } from "../test/support/fixture-site.js";
import { connectMcpClient } from "../test/support/mcp-client.js";

type Task = { name: string; expected: string; steps: Step[] };
type RunInput = { steps: Step[]; includeView?: boolean };
type Measurement = { calls: number; tokens: number; ms: number; succeeded: boolean };

const REPETITIONS = 20;
const REQUIRED_SUCCESSES = 19;
const CHARACTERS_PER_TOKEN = 4;

const createTasks = (url: string): Task[] => [
  {
    name: "Fill a form",
    expected: "Teşekkürler",
    steps: [
      { goto: `${url}/form` },
      { type: { field: "Ad", text: "Deneme" } },
      { type: { field: "E-posta", text: "deneme@example.com" } },
      { select: { field: "Konu", option: "Sipariş" } },
      { type: { field: "Mesaj", text: "Merhaba" } },
      { click: { button: "Gönder" } },
      { wait: { text: "Teşekkürler" } },
    ],
  },
  {
    name: "Search and read",
    expected: "Mavi defter 4",
    steps: [
      { goto: `${url}/search` },
      { type: { field: "Arama", text: "mavi" } },
      { click: { button: "Ara" } },
      { read: { name: "results", section: "Sonuçlar" } },
    ],
  },
  {
    name: "Multi-page order",
    expected: "1042",
    steps: [
      { goto: `${url}/list` },
      { click: { link: "Kırmızı defter 5" } },
      { type: { field: "Adet", text: "3" } },
      { click: { button: "Sepete ekle" } },
      { click: { link: "Siparişi tamamla" } },
      { read: { name: "order", text: "Sipariş no" } },
    ],
  },
];

type McpClient = Awaited<ReturnType<typeof connectMcpClient>>;

async function measure(client: McpClient, inputs: RunInput[], expected: string): Promise<Measurement> {
  const startedAt = performance.now();
  const results = [];
  for (const input of inputs) results.push(await client.call("run", input));
  const characters = JSON.stringify(inputs).length + results.reduce((total, { text }) => total + text.length, 0);
  return {
    calls: inputs.length,
    tokens: Math.round(characters / CHARACTERS_PER_TOKEN),
    ms: Math.round(performance.now() - startedAt),
    succeeded: results.every(({ failed }) => !failed) && results.at(-1)!.text.includes(expected),
  };
}

async function compare({ name, expected, steps }: Task, warmUpUrl: string) {
  const client = await connectMcpClient();
  try {
    await client.call("run", { steps: [{ goto: warmUpUrl }] });
    const stepByStep = await measure(client, steps.map((step) => ({ steps: [step], includeView: true })), expected);
    const lookFirst = await measure(client, [{ steps: steps.slice(0, 1), includeView: true }, { steps: steps.slice(1) }], expected);
    const singleTask: Measurement[] = [];
    for (let run = 0; run < REPETITIONS; run++) singleTask.push(await measure(client, [{ steps }], expected));
    return { name, stepByStep, lookFirst, singleTask };
  } finally {
    await client.close();
  }
}

type Comparison = Awaited<ReturnType<typeof compare>>;

const countSuccesses = (runs: Measurement[]) => runs.filter(({ succeeded }) => succeeded).length;
const averageMs = (runs: Measurement[]) => Math.round(runs.reduce((total, { ms }) => total + ms, 0) / runs.length);

const withSaving = (value: number, baseline: number) => {
  const saving = Math.round((1 - value / baseline) * 100);
  return saving === 0 ? String(value) : `${value} (${saving > 0 ? "-" : "+"}${Math.abs(saving)}%)`;
};

function toRows({ name, stepByStep, lookFirst, singleTask }: Comparison) {
  const row = (method: string, { calls, tokens, ms }: Measurement, successes: string) => ({
    task: name,
    method,
    calls: withSaving(calls, stepByStep.calls),
    "~tokens": withSaving(tokens, stepByStep.tokens),
    ms,
    succeeded: successes,
  });
  return [
    row("step by step", stepByStep, `${countSuccesses([stepByStep])}/1`),
    row("look first", lookFirst, `${countSuccesses([lookFirst])}/1`),
    row("single task", { ...singleTask[0], ms: averageMs(singleTask) }, `${countSuccesses(singleTask)}/${REPETITIONS}`),
  ];
}

const isReliable = ({ stepByStep, lookFirst, singleTask }: Comparison) =>
  stepByStep.succeeded && lookFirst.succeeded && countSuccesses(singleTask) >= REQUIRED_SUCCESSES;

const site = await startFixtureSite();
try {
  const comparisons = await Promise.all(createTasks(site.url).map((task) => compare(task, `${site.url}/confirmation`)));
  console.table(comparisons.flatMap(toRows));
  console.log(`Tokens are estimated as characters / ${CHARACTERS_PER_TOKEN}. All methods run on Tekmil itself; "step by step" returns the page view after every action.`);
  if (!comparisons.every(isReliable)) process.exitCode = 1;
} finally {
  site.close();
}
