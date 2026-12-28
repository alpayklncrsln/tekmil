import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Settings } from "../config/settings.js";
import { describeData } from "../reporting/data-lines.js";
import { maskSecrets } from "../shared/mask.js";
import { NamedFiles } from "../shared/named-files.js";
import { describeStep, type Language } from "../timeline/step-label.js";
import type { Report } from "./report.js";
import type { RunControl, StepState } from "./run-control.js";
import type { Step } from "./steps.js";

export type PastStep = { text: string; state: StepState; ms: number | null };
export type PastRun = { id?: string; steps?: PastStep[]; at: string; isDone: boolean; reason?: string; lines: string[]; hasChanged: boolean };
export type DetailKind = "html" | "webm";

type Performed = { steps: Step[]; control: Pick<RunControl, "progress"> };

const KEPT_RUNS = 100;
const KEPT_LINES = 40;
const DAY_MS = 86_400_000;
const DETAIL_KINDS: DetailKind[] = ["html", "webm"];
const RUN_ID = /^[0-9a-f-]{36}$/;
const OWNER_ONLY = 0o600;

export class JobHistory {
  private files: NamedFiles;
  private directory: string;
  private language: Language;

  constructor(private settings: Pick<Settings, "jobs" | "timeline">) {
    this.language = settings.timeline.language;
    this.files = new NamedFiles(settings.jobs.directory, "jobs", ".history");
    this.directory = join(this.files.directory, "history");
  }

  async read(name: string): Promise<PastRun[]> {
    const runs = await this.load(name);
    const oldest = Date.now() - this.settings.jobs.historyDays * DAY_MS;
    const kept = this.settings.jobs.historyDays ? runs.filter(({ at }) => Date.parse(at) >= oldest).slice(0, KEPT_RUNS) : [];
    if (kept.length < runs.length) {
      await this.files.write(name, JSON.stringify(kept));
      await Promise.all(runs.filter((run) => !kept.includes(run)).map((run) => this.removeDetails(run)));
    }
    return kept;
  }

  async removeExpired(): Promise<void> {
    for (const name of await this.files.list()) await this.read(name);
  }

  async add(name: string, performed: Performed, { status, reason, data }: Pick<Report, "status" | "reason" | "data">): Promise<PastRun> {
    const runs = await this.read(name);
    const isDone = status === "done";
    const lines = describeData(data).slice(0, KEPT_LINES).map(maskSecrets);
    const previous = runs.find((run) => run.isDone);
    const hasChanged = isDone && previous !== undefined && previous.lines.join("\n") !== lines.join("\n");
    const run: PastRun = { at: new Date().toISOString(), isDone, ...(reason && !isDone && { reason: maskSecrets(reason) }), lines, hasChanged, steps: this.describeSteps(performed) };
    if (this.settings.jobs.historyDays) await this.files.write(name, JSON.stringify([run, ...runs]));
    return run;
  }

  async addDetails(name: string, run: PastRun, render: (id: string) => Partial<Record<DetailKind, string | Uint8Array>>): Promise<void> {
    if (!this.settings.jobs.historyDays) return;
    const id = randomUUID();
    await mkdir(this.directory, { recursive: true });
    await Promise.all(Object.entries(render(id)).map(([kind, content]) => writeFile(join(this.directory, `${id}.${kind}`), content, { mode: OWNER_ONLY })));
    const runs = await this.load(name);
    await this.files.write(name, JSON.stringify(runs.map((known) => (known.at === run.at ? { ...known, id } : known))));
  }

  async readDetails(id: string, kind: DetailKind): Promise<Buffer | undefined> {
    return RUN_ID.test(id) ? readFile(join(this.directory, `${id}.${kind}`)).catch(() => undefined) : undefined;
  }

  private async load(name: string): Promise<PastRun[]> {
    try {
      return JSON.parse(await this.files.read(name) ?? "[]") as PastRun[];
    } catch {
      return [];
    }
  }

  private async removeDetails({ id }: PastRun): Promise<void> {
    if (!id || !RUN_ID.test(id)) return;
    await Promise.all(DETAIL_KINDS.map((kind) => rm(join(this.directory, `${id}.${kind}`), { force: true })));
  }

  private describeSteps({ steps, control: { progress } }: Performed): PastStep[] {
    return steps.map((step, index) => ({ text: maskSecrets(describeStep(step, this.language)), state: progress.states[index]!, ms: progress.durations[index] ?? null }));
  }
}
