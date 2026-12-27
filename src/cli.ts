#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { parseArgs } from "node:util";
import * as z from "zod";
import { BROWSER_NAMES } from "./browser/installed-browsers.js";
import { loadSettings } from "./config/settings.js";
import { executeRun } from "./mcp/run-executor.js";
import { SessionProvider } from "./mcp/session-provider.js";
import { renderHtmlReport } from "./reporting/html-report.js";
import { renderJunit } from "./reporting/junit-report.js";
import { createRecord, type RunRecord } from "./reporting/run-record.js";
import { RecordingAlbum } from "./tasks/recording.js";
import { RunControl } from "./tasks/run-control.js";
import { fillInputs, SavedJobs } from "./tasks/saved-jobs.js";
import { followChanges, NewsFinder, runCommand, watch } from "./watcher.js";
import { stepListSchema, type Step } from "./tasks/steps.js";

const USAGE = `Usage: tekmil <job.json or saved job name>... [--browser ${BROWSER_NAMES.join("|")}] [--html file [--record]] [--junit file] [--retries n] [--input name=value]...`;
const WATCH_USAGE = "       tekmil <job>... --every minutes [--times n] [--then command]";
const MAX_RETRIES = 5;
const MINUTE_MS = 60_000;

const optionsSchema = z.object({
  browser: z.enum(BROWSER_NAMES).optional(),
  every: z.coerce.number().min(0).max(43_200).optional(),
  times: z.coerce.number().int().min(1).default(Infinity),
  then: z.string().min(1).optional(),
  html: z.string().optional(),
  junit: z.string().optional(),
  input: z.array(z.string().regex(/^[^=]+=/, "Write --input name=value")).default([]).transform((pairs) => Object.fromEntries(pairs.map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]))),
  record: z.boolean().default(false),
  retries: z.coerce.number().int().min(0).max(MAX_RETRIES).default(0),
}).refine(({ html, record }) => html || !record, "--record needs --html")
  .refine(({ every, then, times }) => every !== undefined || (then === undefined && times === Infinity), "--then and --times need --every")
  .refine(({ every, html, junit }) => every === undefined || (!html && !junit), "--every does not write reports");

async function loadJob(source: string, jobs: SavedJobs): Promise<{ name: string; steps: Step[] }> {
  if (extname(source) !== ".json") return { name: source, steps: await jobs.load(source) };
  return { name: basename(source, ".json"), steps: stepListSchema.parse(JSON.parse((await readFile(source, "utf8")).replace(/^\uFEFF/, ""))) };
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { browser: { type: "string" }, every: { type: "string" }, times: { type: "string" }, then: { type: "string" }, html: { type: "string" }, input: { type: "string", multiple: true }, junit: { type: "string" }, record: { type: "boolean" }, retries: { type: "string" } },
  });
  if (!positionals.length) throw new Error(`${USAGE}\n${WATCH_USAGE}`);
  const { browser, every, times, then, html, input, junit, record: isRecorded, retries } = optionsSchema.parse(values);
  const settings = await loadSettings();
  const jobs = new SavedJobs(settings.jobs.directory);
  const loaded = await Promise.all(positionals.map(async (source) => {
    const { name, steps } = await loadJob(source, jobs);
    const filled = fillInputs(steps, input);
    return { name, steps: every === undefined ? filled : followChanges(filled) };
  }));
  const sessions = new SessionProvider(settings);
  const records: RunRecord[] = [];
  const album = isRecorded ? new RecordingAlbum(settings.recording) : undefined;
  const news = new NewsFinder();
  let isStopped = false;
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
    isStopped = true;
    void sessions.close().finally(() => process.exit(2));
  });

  async function runOnce(name: string, steps: Step[], changes: string[] = []): Promise<RunRecord> {
    const control = new RunControl(steps.length, { ...settings.control, viewerTimeoutMs: 0 }, { recording: album?.open() });
    const report = await executeRun(sessions, { id: 0, steps, control }, false, browser);
    changes.push(...control.changes);
    return createRecord(name, steps, control, report, settings.timeline.language, sessions.current());
  }

  async function findNews(): Promise<string[]> {
    const found: string[] = [];
    try {
      for (const { name, steps } of loaded) {
        const changes: string[] = [];
        found.push(...news.describe(await runOnce(name, steps, changes), changes));
      }
    } finally {
      await sessions.close();
    }
    return found;
  }

  async function announce(lines: string[]): Promise<void> {
    console.log(`${new Date().toISOString()}\n${lines.join("\n")}`);
    if (then) await runCommand(then, `${lines.join("\n")}\n`);
  }

  if (every !== undefined) {
    await watch(findNews, announce, { everyMs: every * MINUTE_MS, times, isStopped: () => isStopped });
    return 0;
  }

  try {
    for (const { name, steps } of loaded) {
      let record = await runOnce(name, steps);
      let retry = 0;
      while (record.report.status !== "done" && retry < retries) {
        retry++;
        album?.discard(record.recording);
        record = await runOnce(name, steps);
      }
      if (retry && record.report.status === "done") record.name = `${name} (flaky, passed on retry ${retry})`;
      records.push(record);
      const { status, progress, reason } = record.report;
      console.log(`${status === "done" ? "PASS" : "FAIL"} ${record.name} ${progress}${reason ? ` - ${reason}` : ""}`);
    }
  } finally {
    await sessions.close();
  }
  if (html) await writeFile(html, renderHtmlReport(records, settings.timeline.language));
  if (junit) await writeFile(junit, renderJunit(records));
  return records.every(({ report }) => report.status === "done") ? 0 : 1;
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(error instanceof z.ZodError ? z.prettifyError(error) : (error as Error).message);
  return 2;
});
