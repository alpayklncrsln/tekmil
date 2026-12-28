import { ConnectedBrowser } from "../browser/connected-browser.js";
import type { Session } from "../browser/session.js";
import { saveSettings, type Settings } from "../config/settings.js";
import { isSecretName, maskSecrets, removeSecretParameters } from "../shared/mask.js";
import type { MessageSocket } from "../shared/socket-server.js";
import { fileNameSchema } from "../shared/named-files.js";
import { describeData } from "../reporting/data-lines.js";
import { renderHtmlReport } from "../reporting/html-report.js";
import { createJobGuide } from "../reporting/job-guide.js";
import { createPlaywrightScript } from "../reporting/playwright-script.js";
import { createRecord } from "../reporting/run-record.js";
import { Film } from "../tasks/film.js";
import { RecordingAlbum } from "../tasks/recording.js";
import { JobHistory, type DetailKind } from "../tasks/job-history.js";
import { requireAllowed } from "../tasks/job-permissions.js";
import { RunControl, type RunOptions } from "../tasks/run-control.js";
import { askForSecrets, fillInputs, leaveSecretsToBrowser, SavedJobs } from "../tasks/saved-jobs.js";
import { StepRecorder } from "../tasks/step-recorder.js";
import { MAX_STEPS, stepListSchema, type Step } from "../tasks/steps.js";
import { runTask } from "../tasks/task-runner.js";
import { describeStep } from "../timeline/step-label.js";

export type Proof = { pictures?: boolean; video?: boolean };
export type JobRequest =
  | { kind: "record"; name: string }
  | { kind: "run"; name: string; inputs: Record<string, string>; proof?: Proof }
  | { kind: "collect"; title: string; table: number }
  | { kind: "track"; title: string; url: string; selector: string };
export type JobOrder =
  | { kind: "record"; name: string }
  | { kind: "run"; name: string; inputs: Record<string, string>; proof?: Proof; isQuiet?: boolean }
  | { kind: "collect"; name: string; table: number };
export type ExportFormat = "playwright" | "guide";
export type DeskCommand = "finish" | "cancel" | "approve" | "refuse" | "dismiss";

type Outcome = { kind: JobRequest["kind"]; name: string; isDone: boolean; hasChanged?: boolean; reason?: string; lines: string[] };
type Recording = { kind: "record"; name: string; recorder: StepRecorder; end: (isKept: boolean) => void };
type Running = { kind: "run" | "collect"; name: string; steps: Step[]; control: RunControl };

const SHOWN_STEPS = 4;
const BADGE_MS = 400;
const TAB_CHECK_MS = 250;
const SHOWN_RUNS = 5;
const PASSWORD_QUESTIONS = {
  tr: "Şifre gerekiyor. Sayfada tarayıcının önerdiği şifreyi seç. Öneri yoksa şifreyi sayfaya yaz, sonra Devam et'e bas.",
  en: "A password is needed. On the page, choose the one your browser offers. If it offers none, type it there and press Continue.",
};
const LONGEST_BADGE = 4;
const LONGEST_TITLE = 50;

const siteOf = (steps: Step[]): string => {
  const first = steps.find((step) => "goto" in step);
  return first && URL.canParse(first.goto) ? new URL(first.goto).host : "";
};

const toJobName = (title: string): string => title.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").replace(/^[^\p{L}\p{N}]+/u, "").slice(0, LONGEST_TITLE).trim() || "Tekmil";

export class JobDesk {
  private jobs: SavedJobs;
  private history: JobHistory;
  private work?: Recording | Running;
  private isBusy = false;
  private outcome?: Outcome;

  constructor(private settings: Settings) {
    this.jobs = new SavedJobs(settings.jobs);
    this.history = new JobHistory(settings);
    void this.history.removeExpired().catch(() => {});
  }

  get isWorking(): boolean {
    return this.isBusy;
  }

  async describe(): Promise<object> {
    const jobs = await this.listAllowed();
    return {
      language: this.settings.timeline.language,
      historyDays: this.settings.jobs.historyDays,
      jobs: await Promise.all(jobs.map(async ({ name, inputs, site }) => ({
        name,
        site,
        inputs: inputs.map((input) => ({ name: input, isSecret: isSecretName(input) })),
        runs: (await this.history.read(name)).slice(0, SHOWN_RUNS),
      }))),
      work: this.describeWork(),
      outcome: this.outcome,
    };
  }

  async countBySite(): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const { site } of await this.listAllowed()) if (site) counts[site] = (counts[site] ?? 0) + 1;
    return counts;
  }

  private async listAllowed(): Promise<{ name: string; inputs: string[]; site: string }[]> {
    const jobs = (await this.jobs.describe()).filter(({ permission }) => permission !== "never");
    return Promise.all(jobs.map(async ({ name, inputs }) => ({ name, inputs, site: siteOf(await this.jobs.load(name)) })));
  }

  async export(name: string, format: ExportFormat): Promise<{ file: string; content: string }> {
    const steps = await this.jobs.load(name);
    const { language } = this.settings.timeline;
    return format === "guide"
      ? { file: `${name}.html`, content: createJobGuide(name, steps, language) }
      : { file: `${name}.spec.ts`, content: createPlaywrightScript(name, steps, language) };
  }

  async prepare(request: JobRequest): Promise<JobOrder> {
    if (this.isBusy) throw new Error("busy");
    if (request.kind === "collect") return { kind: "collect", name: toJobName(request.title), table: request.table };
    if (request.kind === "track") return this.saveTracking(request);
    await this.check(request);
    return request;
  }

  async keepHistoryFor(days: number): Promise<void> {
    await saveSettings("jobs", { historyDays: days });
    this.settings.jobs.historyDays = days;
    await this.history.removeExpired();
  }

  readDetails(id: string, kind: DetailKind): Promise<Buffer | undefined> {
    return this.history.readDetails(id, kind);
  }

  fail(kind: JobRequest["kind"], reason: string): void {
    if (!this.isBusy) this.outcome = { kind, name: "", isDone: false, reason, lines: [] };
  }

  private async saveTracking({ title, url, selector }: Extract<JobRequest, { kind: "track" }>): Promise<JobOrder> {
    if (!/^https?:/i.test(url)) throw new Error("page");
    const base = toJobName(title);
    let name = base;
    for (let copy = 2; await this.jobs.has(name); copy++) name = `${base} ${copy}`;
    requireAllowed(name, this.settings.jobs);
    const label = this.settings.timeline.language === "tr" ? "değer" : "value";
    await this.jobs.save(name, [{ goto: removeSecretParameters(url) }, { read: { name: label, selector } }]);
    return { kind: "run", name, inputs: {}, isQuiet: true };
  }

  private async check(order: Extract<JobRequest, { name: string }>): Promise<void> {
    fileNameSchema.parse(order.name);
    if (order.kind === "record" && await this.jobs.has(order.name)) throw new Error("exists");
    if (order.kind === "run") {
      requireAllowed(order.name, this.settings.jobs);
      fillInputs(leaveSecretsToBrowser(await this.jobs.load(order.name), order.inputs), order.inputs);
    }
  }

  async perform(order: JobOrder, socket: MessageSocket): Promise<void> {
    if (this.isBusy) return socket.close();
    this.isBusy = true;
    this.outcome = undefined;
    const showBadge = (text: string, isProblem = false) => socket.send(JSON.stringify({ id: 0, method: "Tekmil.badge", params: { text, isProblem } }));
    const badge = setInterval(() => showBadge(this.describeProgress()), BADGE_MS);
    const browser = ConnectedBrowser.overSocket(socket, this.settings);
    try {
      const session = await browser.openSession({ ...this.settings, browser: { ...this.settings.browser, watchIn: order.kind === "run" && order.isQuiet ? "panel" : "browser" } });
      this.outcome = await (order.kind === "record" ? this.record(order.name, session, socket) : order.kind === "run" ? this.run(order.name, order.inputs, session, order.proof) : this.collect(order.name, order.table, session));
    } catch (error) {
      this.outcome = { kind: order.kind, name: order.name, isDone: false, reason: (error as Error).message, lines: [] };
    } finally {
      clearInterval(badge);
      showBadge(this.outcome ? (this.outcome.isDone ? "✓" : "✕") : "", this.outcome?.isDone === false);
      this.work = undefined;
      this.isBusy = false;
      await browser.close().catch(() => {});
    }
  }

  command(command: DeskCommand): void {
    const { work } = this;
    if (command === "dismiss") this.outcome = undefined;
    else if (work?.kind === "record") work.end(command === "finish");
    else if (work) work.control.apply(command === "approve" ? { action: "answer", text: "" } : { action: "stop" });
  }

  private describeProgress(): string {
    const { work } = this;
    if (!work || work.kind === "record") return "●";
    const { control, steps } = work;
    if (control.progress.question) return "!";
    const progress = `${control.completed}/${steps.length}`;
    return progress.length > LONGEST_BADGE ? `${Math.floor(control.completed / steps.length * 100)}%` : progress;
  }

  private describeWork(): object | undefined {
    const { work } = this;
    const { language } = this.settings.timeline;
    if (!work) return this.isBusy ? { kind: "start" } : undefined;
    if (work.kind === "record") {
      const { steps } = work.recorder;
      return { kind: "record", name: work.name, count: steps.length, lines: steps.slice(-SHOWN_STEPS).map((step) => maskSecrets(describeStep(step as Step, language))) };
    }
    const { control, steps } = work;
    return { kind: work.kind, name: work.name, count: control.completed, total: steps.length, lines: [maskSecrets(describeStep(steps[control.currentStep]!, language))], question: control.progress.question?.text };
  }

  private async record(name: string, session: Session, socket: MessageSocket): Promise<Outcome | undefined> {
    const { url } = await session.location();
    if (!/^https?:/i.test(url)) throw new Error("page");
    const recorder = new StepRecorder(url);
    let isKept = false;
    const ended = new Promise<void>((resolve) => {
      const watch = setInterval(() => session.isClosed && end(true), TAB_CHECK_MS);
      const end = (keeps: boolean) => {
        clearInterval(watch);
        isKept = keeps;
        resolve();
      };
      this.work = { kind: "record", name, recorder, end };
      socket.addEventListener("close", () => end(true));
    });
    await session.actions.record({ onEvent: (event) => recorder.add(event), onNewPage: () => recorder.startPage() }, () => ended).catch((error: unknown) => {
      if (recorder.steps.length < 2) throw error;
    });
    if (!isKept) return undefined;
    if (recorder.steps.length < 2) throw new Error("empty");
    const steps = askForSecrets(stepListSchema.parse(recorder.steps.slice(0, MAX_STEPS)));
    await this.jobs.save(name, steps);
    const { language } = this.settings.timeline;
    return { kind: "record", name, isDone: true, lines: [...steps.map((step) => describeStep(step, language)), ...recorder.notRecorded.map((action) => `! ${action}`)] };
  }

  private async run(name: string, inputs: Record<string, string>, session: Session, { pictures, video }: Proof = {}): Promise<Outcome> {
    const template = await this.jobs.load(name);
    const steps = fillInputs(leaveSecretsToBrowser(template, inputs), inputs);
    const memory = await this.jobs.recall(name);
    const { recording: limits, timeline: { language } } = this.settings;
    const film = video ? new Film(limits) : undefined;
    const control = this.begin("run", name, steps, { memory, film, recording: pictures ? new RecordingAlbum(limits).open() : undefined });
    const report = await runTask(session, steps, false, control);
    const isDone = report.status === "done";
    const repairs = isDone && memory ? await this.jobs.keep(name, template, memory) : [];
    const past = await this.history.add(name, { steps, control }, report);
    const { hasChanged, lines, reason } = past;
    const record = await createRecord(name, steps, control, report, language, pictures ? session : undefined);
    const webm = film?.finish();
    await this.history.addDetails(name, past, (id) => ({
      html: renderHtmlReport([{ ...record, video: webm && `${id}.webm` }], language, name),
      ...(webm && { webm }),
    }));
    return { kind: "run", name, isDone, reason, hasChanged, lines: [...lines, ...repairs] };
  }

  private async collect(name: string, table: number, session: Session): Promise<Outcome> {
    const steps: Step[] = [{ collect: { name, table } }];
    const { status, reason, data } = await runTask(session, steps, false, this.begin("collect", name, steps));
    return { kind: "collect", name, isDone: status === "done", reason: reason && maskSecrets(reason), lines: describeData(data) };
  }

  private begin(kind: Running["kind"], name: string, steps: Step[], options: Pick<RunOptions, "memory" | "film" | "recording"> = {}): RunControl {
    const { control: limits } = this.settings;
    const control = new RunControl(steps.length, { ...limits, viewerTimeoutMs: limits.responseTimeoutMs, watchedStepDelayMs: 0 }, { ...options, passwordQuestion: PASSWORD_QUESTIONS[this.settings.timeline.language] });
    this.work = { kind, name, steps, control };
    return control;
  }
}
