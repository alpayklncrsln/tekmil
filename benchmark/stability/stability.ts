import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Browser } from "../../src/browser/browser.js";
import { settingsSchema } from "../../src/config/settings.js";
import type { Report } from "../../src/tasks/report.js";
import { runTask } from "../../src/tasks/task-runner.js";
import { JOBS, type Job } from "./pattern-jobs.js";
import { PatternSite, type Chaos } from "./pattern-site.js";

type Verdict = "right" | "said so" | "WRONG";
type Condition = { chaos: Chaos; mustSucceed: boolean };
type Outcome = { job: string; verdict: Verdict; ms: number; detail: string };

const CONDITIONS: Record<string, Condition> = {
  calm: { chaos: {}, mustSucceed: true },
  late: { chaos: { latestMs: 1_500 }, mustSucceed: true },
  dropping: { chaos: { latestMs: 300, dropped: 0.12 }, mustSucceed: false },
  empty: { chaos: { latestMs: 300, empty: 0.12 }, mustSucceed: false },
  busy: { chaos: { latestMs: 300, busy: 0.12 }, mustSucceed: false },
  "lost answers": { chaos: { latestMs: 300, lostAnswers: 0.5 }, mustSucceed: false },
};
const ADMITS = /\((?:stopped|only this page|the page was still working)|may be missing|Bir sorun oluştu/;
const DETAIL_LENGTH = 400;

const [, , repeatsText = "10", chosen = Object.keys(CONDITIONS).join(","), lanesText = "4"] = process.argv;
const repeats = Number(repeatsText);

const directory = await mkdtemp(join(tmpdir(), "tekmil-stability-"));
const site = new PatternSite();
await site.open();
const browser = await Browser.launch(settingsSchema.parse({ browser: { headless: true }, data: { directory } }));

function judge(job: Job, report: Report, run: string): { verdict: Verdict; detail: string } {
  const text = JSON.stringify(report.data?.out ?? "").replaceAll("\\n", "\n");
  const sent = site.submissions.filter((submission) => submission.run === run);
  const detail = `${report.reason ?? text} | notes ${JSON.stringify(report.notes ?? [])} | sent ${JSON.stringify(sent.map(({ body }) => body))}`.slice(0, DETAIL_LENGTH);
  const isWronglySent = sent.length > (job.submission ? 1 : 0) || sent.some(({ body }) => body !== JSON.stringify(job.submission));
  if (isWronglySent) return { verdict: "WRONG", detail };
  if (report.status === "done" && job.answer.test(text) && !ADMITS.test(text)) return { verdict: "right", detail };
  if (report.status !== "done" || ADMITS.test(text)) return { verdict: "said so", detail };
  return { verdict: "WRONG", detail };
}

async function attempt(job: Job, run: string): Promise<Outcome> {
  const session = await browser.openSession();
  const startedAt = performance.now();
  try {
    const report = await runTask(session, job.steps((path) => `${site.address}${path}?run=${run}`));
    return { job: job.name, ms: performance.now() - startedAt, ...judge(job, report, run) };
  } finally {
    await session.close();
  }
}

const median = (values: number[]) => values.toSorted((first, second) => first - second)[Math.floor(values.length / 2)] ?? 0;

let hasFailed = false;
for (const [position, name] of chosen.split(",").entries()) {
  const { chaos, mustSucceed } = CONDITIONS[name];
  site.begin(chaos, position + 1);
  const waiting = Array.from({ length: repeats }, (_, round) => JOBS.map((job, index) => ({ job, run: `${position}-${round}-${index}` }))).flat();
  const outcomes: Outcome[] = [];
  await Promise.all(Array.from({ length: Number(lanesText) }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) outcomes.push(await attempt(next.job, next.run));
  }));
  const count = (verdict: Verdict) => outcomes.filter((outcome) => outcome.verdict === verdict).length;
  console.log(`${name}: ${count("right")} right, ${count("said so")} said so, ${count("WRONG")} WRONG of ${outcomes.length}; median ${(median(outcomes.map(({ ms }) => ms)) / 1_000).toFixed(1)} s`);
  const reported = outcomes.filter(({ verdict }) => verdict === "WRONG" || (mustSucceed && verdict !== "right"));
  reported.forEach(({ job, verdict, detail }) => console.log(`  ${verdict} · ${job}: ${detail}`));
  hasFailed ||= reported.length > 0;
}

await browser.close();
site.close();
await rm(directory, { recursive: true, force: true });
process.exit(hasFailed ? 1 : 0);
