import { spawn } from "node:child_process";
import { sleep } from "./shared/time.js";
import type { Step } from "./tasks/steps.js";
import type { RunRecord } from "./reporting/run-record.js";

type WatchOptions = { waitUntil: (startedAt: number) => number; startsNow: boolean; times: number; isStopped: () => boolean };

const POLL_MS = 500;

export const collects = (steps: Step[]): boolean => steps.some((step) => "collect" in step);

export function followChanges(steps: Step[]): Step[] {
  return steps.map((step) => ("collect" in step ? { collect: { ...step.collect, compareWithLast: true } } : step));
}

export class NewsFinder {
  private failures = new Map<string, string>();

  describe({ name, report }: RunRecord, changes: string[]): string[] {
    const failure = report.status === "done" ? undefined : report.reason ?? report.status;
    const previous = this.failures.get(name);
    if (failure === undefined) this.failures.delete(name);
    else this.failures.set(name, failure);
    if (failure !== undefined) return failure === previous ? [] : [`${name} could not be checked: ${failure}`];
    return [...(previous === undefined ? [] : [`${name} can be checked again`]), ...changes.map((change) => `${name}: ${change}`)];
  }
}

export async function watch(check: () => Promise<string[]>, onNews: (news: string[]) => Promise<void>, { waitUntil, startsNow, times, isStopped }: WatchOptions): Promise<void> {
  async function rest(until: number): Promise<void> {
    while (!isStopped() && Date.now() < until) await sleep(Math.min(POLL_MS, until - Date.now()));
  }

  if (!startsNow) await rest(waitUntil(Date.now()));
  for (let round = 1; !isStopped(); round++) {
    const startedAt = Date.now();
    const news = await check();
    if (news.length) await onNews(news);
    if (round >= times) return;
    await rest(waitUntil(startedAt));
  }
}

export function runCommand(command: string, input: string): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, stdio: ["pipe", "inherit", "inherit"], windowsHide: true });
    child.stdin.on("error", () => {});
    child.on("error", ({ message }) => { console.error(`--then failed: ${message}`); });
    child.on("close", (code) => {
      if (code) console.error(`--then ended with code ${code}`);
      resolve();
    });
    child.stdin.end(input);
  });
}
