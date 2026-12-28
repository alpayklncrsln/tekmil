#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import * as z from "zod";
import { BROWSER_NAMES } from "./browser/installed-browsers.js";
import { loadSettings } from "./config/settings.js";
import { describeJob, describeRecord } from "./cli-output.js";
import { executeRun } from "./mcp/run-executor.js";
import { SessionProvider } from "./mcp/session-provider.js";
import { TimelineController } from "./mcp/timeline-controller.js";
import { renderHtmlReport } from "./reporting/html-report.js";
import { renderJunit } from "./reporting/junit-report.js";
import { createRecord, type RunRecord } from "./reporting/run-record.js";
import { findNextTime, parseDays, parseTimes } from "./schedule.js";
import { notify } from "./shared/notifier.js";
import { openAddress } from "./shared/open-address.js";
import { poll, sleep } from "./shared/time.js";
import { describeResult, loadRows, saveResults, type InputRow } from "./tasks/input-rows.js";
import { Film } from "./tasks/film.js";
import { askFirst, questionFor, requireAllowed } from "./tasks/job-permissions.js";
import { RecordingAlbum } from "./tasks/recording.js";
import { RunControl } from "./tasks/run-control.js";
import { JobHistory } from "./tasks/job-history.js";
import { fillInputs, findInputs, SavedJobs } from "./tasks/saved-jobs.js";
import { collects, followChanges, NewsFinder, runCommand, watch } from "./watcher.js";
import { stepListSchema, type Step } from "./tasks/steps.js";

const USAGE = `Usage: tekmil <job.json or saved job name>... [--browser ${BROWSER_NAMES.join("|")}] [--html file [--record]] [--junit file] [--video file.webm] [--retries n] [--input name=value]... [--from rows.csv|rows.xlsx] [--watch]`;
const LIST_USAGE = "       tekmil --list";
const WATCH_USAGE = "       tekmil <job>... --every minutes | --at 09:00[,18:30] [--on mon,tue] [--times n] [--then command] [--notify]";
const MAX_RETRIES = 5;
const MINUTE_MS = 60_000;
const VIEWER_WAIT_MS = 20_000;
const LAST_LOOK_MS = 1_500;
const VIEWER_POLL_MS = 100;

type LoadedJob = { name: string; saved?: string; template?: Step[]; steps: Step[]; row?: InputRow; number?: number };

const optionsSchema = z.object({
  browser: z.enum(BROWSER_NAMES).optional(),
  every: z.coerce.number().min(0).max(43_200).optional(),
  at: z.string().transform(parseTimes).optional(),
  on: z.string().transform(parseDays).default([]),
  notify: z.boolean().default(false),
  times: z.coerce.number().int().min(1).default(Infinity),
  then: z.string().min(1).optional(),
  html: z.string().optional(),
  junit: z.string().optional(),
  video: z.string().min(1).optional(),
  input: z.array(z.string().regex(/^[^=]+=/, "Write --input name=value")).default([]).transform((pairs) => Object.fromEntries(pairs.map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]))),
  from: z.string().min(1).optional(),
  list: z.boolean().default(false),
  watch: z.boolean().default(false),
  record: z.boolean().default(false),
  retries: z.coerce.number().int().min(0).max(MAX_RETRIES).default(0),
}).refine(({ html, record }) => html || !record, "--record needs --html")
  .refine(({ every, at }) => every === undefined || at === undefined, "Give either --every or --at")
  .refine(({ at, on }) => at !== undefined || !on.length, "--on needs --at")
  .refine(({ every, at, then, times }) => (every ?? at) !== undefined || (then === undefined && times === Infinity), "--then and --times need --every or --at")
  .refine(({ every, at, html, junit, video }) => (every ?? at) === undefined || (!html && !junit && !video), "--every and --at do not write reports or videos")
  .refine(({ every, at, from, watch: isWatched }) => (every ?? at) === undefined || (from === undefined && !isWatched), "--every and --at do not go with --from or --watch");

async function loadJob(source: string, jobs: SavedJobs): Promise<LoadedJob> {
  if (extname(source) !== ".json") {
    const steps = await jobs.load(source);
    return { name: source, saved: source, template: steps, steps };
  }
  return { name: basename(source, ".json"), steps: stepListSchema.parse(JSON.parse((await readFile(source, "utf8")).replace(/^\uFEFF/, ""))) };
}

async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^(?:y|yes|e|evet)$/i.test((await terminal.question(`${question} (e/y) `)).trim());
  } finally {
    terminal.close();
  }
}

async function expandRows({ name, saved, template, steps }: LoadedJob, file: string, input: Record<string, string>): Promise<LoadedJob[]> {
  const wanted = findInputs(steps).filter((key) => !Object.hasOwn(input, key));
  if (!wanted.length) throw new Error(`"${name}" has no {{name}} place for the columns of "${file}"`);
  const rows = await loadRows(file, wanted, (path) => resolve(path));
  return rows.map((row, index) => ({ name: `${name} row ${index + 1}`, saved, template, steps: fillInputs(steps, { ...row, ...input }), row, number: index + 1 }));
}

async function openView(timeline: TimelineController): Promise<void> {
  const address = await timeline.openView();
  console.log(`Live view: ${address}`);
  if (process.stdout.isTTY) openAddress(address);
  await poll(async () => timeline.isWatched, { until: Boolean, timeoutMs: VIEWER_WAIT_MS, intervalMs: VIEWER_POLL_MS });
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { at: { type: "string" }, on: { type: "string" }, notify: { type: "boolean" }, browser: { type: "string" }, every: { type: "string" }, times: { type: "string" }, then: { type: "string" }, from: { type: "string" }, html: { type: "string" }, list: { type: "boolean" }, watch: { type: "boolean" }, input: { type: "string", multiple: true }, junit: { type: "string" }, video: { type: "string" }, record: { type: "boolean" }, retries: { type: "string" } },
  });
  if (!positionals.length && !values.list) throw new Error([USAGE, WATCH_USAGE, LIST_USAGE].join("\n"));
  const { from, list, watch: isWatched, at, on, notify: isNotified, browser, every, times, then, html, input, junit, video, record: isRecorded, retries } = optionsSchema.parse(values);
  const settings = await loadSettings();
  const jobs = new SavedJobs(settings.jobs);
  if (list) {
    console.log((await jobs.describe()).map(describeJob).join("\n") || "No saved jobs");
    return 0;
  }
  if (from !== undefined && positionals.length > 1) throw new Error("--from takes one job");
  if (isWatched && !settings.timeline.enabled) throw new Error("--watch needs timeline.enabled");
  const { language } = settings.timeline;
  const asked = new Set<string>();
  const isScheduled = (every ?? at) !== undefined;
  const loaded = await Promise.all(positionals.map(async (source) => {
    const job = await loadJob(source, jobs);
    if (requireAllowed(job.name, settings.jobs) === "ask") asked.add(job.name);
    if (from !== undefined) return expandRows(job, from, input);
    const filled = fillInputs(job.steps, input);
    if (every !== undefined && !collects(filled)) throw new Error("--every needs a job with a `collect` step, whose rows are compared each time; --at runs any job");
    return [{ ...job, steps: isScheduled ? followChanges(filled) : filled }];
  })).then((groups): LoadedJob[] => groups.flat());
  for (const name of asked) {
    if (!isWatched && !await confirm(questionFor(name, language))) throw new Error(`"${name}" was not approved. It runs only when the user says yes in a terminal or in the live view (--watch)`);
  }
  const sessions = new SessionProvider(settings);
  const timeline = isWatched ? new TimelineController(sessions, settings) : undefined;
  const records: RunRecord[] = [];
  const album = isRecorded ? new RecordingAlbum(settings.recording) : undefined;
  const film = video ? new Film(settings.recording) : undefined;
  const news = new NewsFinder();
  const history = new JobHistory(settings);
  let isStopped = false;
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
    isStopped = true;
    void sessions.close().finally(() => process.exit(2));
  });

  async function runOnce({ name, saved, template }: LoadedJob, steps: Step[], changes: string[] = []): Promise<RunRecord> {
    const recording = album?.open();
    const memory = saved && template ? await jobs.recall(saved, steps.length - template.length) : undefined;
    const run = timeline?.track(steps, { recording, memory, film }) ?? { id: 0, steps, control: new RunControl(steps.length, { ...settings.control, viewerTimeoutMs: 0 }, { recording, memory, film }) };
    const { control } = run;
    const report = await executeRun(sessions, run, false, browser);
    timeline?.complete(run, { steps }, report, "");
    changes.push(...control.changes);
    if (saved) await history.add(saved, run, report);
    if (memory && report.status === "done") (await jobs.keep(saved!, template!, memory)).forEach((line) => console.log(line));
    return createRecord(name, steps, control, report, language, sessions.current());
  }

  async function runWithRetries(job: LoadedJob, steps: Step[], changes: string[] = []): Promise<RunRecord> {
    let record = await runOnce(job, steps, changes);
    let retry = 0;
    while (record.report.status !== "done" && !record.report.user?.stopped && retry < retries) {
      retry++;
      album?.discard(record.recording);
      record = await runOnce(job, steps, changes);
    }
    if (retry && record.report.status === "done" && !isScheduled) record.name = `${job.name} (flaky, passed on retry ${retry})`;
    return record;
  }

  async function findNews(): Promise<string[]> {
    const found: string[] = [];
    try {
      for (const job of loaded) {
        const { steps } = job;
        const changes: string[] = [];
        const record = await runWithRetries(job, steps, changes);
        found.push(...(collects(steps) ? news.describe(record, changes) : describeRecord(record)));
      }
    } finally {
      await sessions.close();
    }
    return found;
  }

  async function sendNotice(lines: string[]): Promise<void> {
    if (isNotified) (await notify(lines, settings.notifications)).forEach((problem) => console.error(problem));
  }

  async function announce(lines: string[]): Promise<void> {
    console.log(`${new Date().toISOString()}\n${lines.join("\n")}`);
    if (then) await runCommand(then, `${lines.join("\n")}\n`);
    await sendNotice(lines);
  }

  if (isScheduled) {
    const waitUntil = (startedAt: number) => (at ? findNextTime(at, on, new Date(startedAt)).getTime() : startedAt + every! * MINUTE_MS);
    if (at) console.log(`next run ${new Date(waitUntil(Date.now())).toLocaleString()}`);
    await watch(findNews, announce, { waitUntil, startsNow: at === undefined, times, isStopped: () => isStopped });
    return 0;
  }

  const results: Record<string, string>[] = [];
  let wasRefused = false;
  try {
    if (timeline) await openView(timeline);
    for (const [index, job] of loaded.entries()) {
      const { steps: given, row, number } = job;
      if (isStopped) break;
      const steps = isWatched && index === 0 ? [...asked].reduceRight((rest, job) => askFirst(job, rest, language), given) : given;
      const record = await runWithRetries(job, steps);
      records.push(record);
      const { status, reason } = record.report;
      const [outcome, ...details] = describeRecord(record);
      console.log(outcome);
      if (row) results.push(describeResult(row, number!, record.report.data ?? {}, status === "done" ? undefined : reason ?? status));
      else details.forEach((line) => console.log(line));
      if (record.report.user?.stopped) {
        wasRefused = true;
        break;
      }
    }
    if (timeline?.isWatched) await sleep(LAST_LOOK_MS);
  } finally {
    if (results.length) console.log(`results ${await saveResults(settings.data.directory, from!, results)}`);
    await sessions.close();
  }
  if (isNotified) await sendNotice(records.map((record) => describeRecord(record)[0]));
  if (html) await writeFile(html, renderHtmlReport(records, language));
  const filmed = film?.finish();
  if (filmed) await writeFile(video!, filmed);
  if (junit) await writeFile(junit, renderJunit(records));
  return !wasRefused && records.every(({ report }) => report.status === "done") ? 0 : 1;
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(error instanceof z.ZodError ? z.prettifyError(error) : (error as Error).message);
  return 2;
});
