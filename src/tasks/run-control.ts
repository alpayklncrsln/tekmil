import type { Settings } from "../config/settings.js";
import { HandoverRequest, Interruption, PauseRequest, StopRequest, type Guard } from "../shared/interruption.js";
import { sleep } from "../shared/time.js";
import type { GivenAnswer } from "./late-answer.js";
import type { ErrorEntry } from "./diagnostics.js";
import type { Evidence } from "./evidence.js";
import type { Film } from "./film.js";
import type { StepView } from "./page-recorder.js";
import type { Recording } from "./recording.js";
import { StepError, type AttemptData, type ErrorComparison, type FailedAttempt, type UserActivity } from "./report.js";
import type { TargetMemory } from "./target-memory.js";

export type StepState = "waiting" | "active" | "done" | "failed" | "blocked";

export type RunPhase = "running" | "paused" | "asking" | "finished";

export type Question = { text: string; wantsAnswer: boolean };

export type AttemptProgress = { step: number; total: number; passed: number; failures: FailedAttempt[] };

export type AttemptGroup = AttemptProgress & { data: AttemptData[]; results?: string };

export type RunProgress = { phase: RunPhase; states: StepState[]; durations: (number | null)[]; speed: number; attempts: AttemptProgress[]; question?: Question; willHandOver?: true; pictures?: number[] };

export type RunCommand =
  | { action: "pause" | "resume" | "stop" }
  | { action: "speed"; value: number }
  | { action: "block" | "allow"; step: number }
  | { action: "answer"; text: string };

export type RunOptions = { announce?: (index: number) => void; speed?: number; previousErrors?: ErrorEntry[]; recording?: Recording; evidence?: Evidence; memory?: TargetMemory; film?: Film; passwordQuestion?: string };

const RESPONSE_POLL_MS = 50;
const VIEWER_PRESENCE_MS = 2_000;

export class RunControl implements Guard {
  readonly progress: RunProgress;
  errors: ErrorEntry[] = [];
  readonly earlierErrors: ErrorEntry[] = [];
  givenAnswer?: GivenAnswer;
  comparison?: ErrorComparison;
  readonly previousErrors: ErrorEntry[];
  readonly attemptGroups: AttemptGroup[] = [];
  readonly stepViews: StepView[] = [];
  readonly changes: string[] = [];
  recording?: Recording;
  readonly evidence?: Evidence;
  readonly memory?: TargetMemory;
  readonly film?: Film;
  readonly passwordQuestion?: string;
  private announce?: (index: number) => void;
  private stopper = new AbortController();
  private current = 0;
  private startedAt = 0;
  private viewerSeenAt = 0;
  private answer = "";
  private answers: Record<string, string> = {};
  private operatedBrowser = false;
  private tabInputAt?: number;

  constructor(stepCount: number, private settings: Settings["control"], { announce, speed = 1, previousErrors = [], recording, evidence, memory, film, passwordQuestion }: RunOptions = {}) {
    this.announce = announce;
    this.previousErrors = previousErrors;
    this.recording = recording;
    this.evidence = evidence;
    this.memory = memory;
    this.film = film;
    this.passwordQuestion = passwordQuestion;
    this.progress = { phase: "running", states: Array(stepCount).fill("waiting"), durations: Array(stepCount).fill(null), speed, attempts: this.attemptGroups };
  }

  get stopSignal(): AbortSignal {
    return this.stopper.signal;
  }

  get currentStep(): number {
    return this.current;
  }

  get completed(): number {
    return this.progress.states.filter((state) => state === "done").length;
  }

  get userActivity(): UserActivity | undefined {
    const blockedSteps = this.progress.states.flatMap((state, index) => (state === "blocked" ? [index + 1] : []));
    const activity: UserActivity = {
      ...(this.stopSignal.aborted && { stopped: true }),
      ...(blockedSteps.length && { blockedSteps }),
      ...(this.operatedBrowser && { operatedBrowser: true }),
      ...(Object.keys(this.answers).length && { answers: this.answers }),
    };
    return Object.keys(activity).length ? activity : undefined;
  }

  apply(command: RunCommand): void {
    if (this.progress.phase === "finished") return;
    if (command.action === "pause") this.tabInputAt = undefined;
    switch (command.action) {
      case "pause": return this.pause();
      case "resume": return this.resume();
      case "stop": return this.stopper.abort();
      case "speed": return void (this.progress.speed = command.value);
      case "block": return this.block(command.step);
      case "allow": return this.allow(command.step);
      case "answer": return this.resume(command.text);
    }
  }

  get hasViewer(): boolean {
    return Date.now() - this.viewerSeenAt < VIEWER_PRESENCE_MS;
  }

  get takesPictures(): boolean {
    return this.recording !== undefined || Boolean(this.evidence?.isActive);
  }

  createLane(): RunControl {
    return Object.create(this, { evidence: { value: undefined } });
  }

  async finishEvidence(): Promise<void> {
    if (!this.evidence) return;
    await this.evidence.finish();
    this.progress.pictures = this.evidence.steps;
  }

  noteViewer(): void {
    this.viewerSeenAt = Date.now();
  }

  noteIntervention(changesPage: boolean): void {
    if (this.progress.phase === "finished") return;
    this.operatedBrowser ||= changesPage;
    if (changesPage && this.progress.phase !== "asking") this.progress.willHandOver = true;
    this.pause();
  }

  noteTabInput(changesPage: boolean): void {
    if (this.progress.phase === "running" || this.tabInputAt !== undefined) this.tabInputAt = Date.now();
    this.noteViewer();
    this.noteIntervention(changesPage);
  }

  isBlocked(index: number): boolean {
    return this.progress.states[index] === "blocked";
  }

  get isCurrentBlocked(): boolean {
    return this.isBlocked(this.current);
  }

  beginAttempts(total: number): AttemptGroup {
    const group: AttemptGroup = { step: this.current, total, passed: 0, failures: [], data: [] };
    const known = this.attemptGroups.findIndex(({ step }) => step === this.current);
    this.attemptGroups.splice(known < 0 ? this.attemptGroups.length : known, 1, group);
    return group;
  }

  takeRecording(): Recording | undefined {
    const { recording } = this;
    this.recording = undefined;
    return recording;
  }

  announceCurrent(): void {
    this.announce?.(this.current);
  }

  async rest(ms: number): Promise<void> {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      await this.waitUntilResumed();
      if (this.isCurrentBlocked) this.throwIfInterrupted();
      await sleep(Math.min(RESPONSE_POLL_MS, Math.max(0, deadline - Date.now())));
    }
  }

  enter(index: number): void {
    this.current = index;
  }

  begin(index: number): void {
    if (this.progress.states[index] === "waiting") this.announce?.(index);
    this.progress.states[index] = "active";
    this.startedAt = performance.now();
  }

  async holdForViewer(): Promise<void> {
    const heldAt = Date.now();
    const isTooEarly = () => Date.now() - heldAt < this.settings.watchedStepDelayMs / this.progress.speed;
    while (isTooEarly() && this.hasViewer) {
      this.throwIfInterrupted();
      await sleep(RESPONSE_POLL_MS);
    }
  }

  startClock(): void {
    this.startedAt = performance.now();
  }

  settle(index: number, state: "done" | "failed"): void {
    if (this.progress.states[index] !== "waiting") this.progress.durations[index] = Math.round(performance.now() - this.startedAt);
    this.progress.states[index] = state;
  }

  release(index: number): void {
    if (this.progress.states[index] === "active") this.progress.states[index] = "waiting";
  }

  finish(): void {
    this.progress.phase = "finished";
    this.progress.question = undefined;
  }

  async ask(question: string, answerName?: string): Promise<void> {
    this.answer = "";
    this.progress.question = { text: question, wantsAnswer: answerName !== undefined };
    this.progress.phase = "asking";
    await this.waitUntilResumed();
    if (answerName !== undefined) this.answers[answerName] = this.answer;
  }

  async waitUntilResumed(): Promise<void> {
    const { viewerTimeoutMs, responseTimeoutMs } = this.settings;
    const startedAt = Date.now();
    for (;;) {
      this.throwIfStopped();
      if (this.hasLeftTab) this.resume();
      if (this.progress.phase === "running") {
        if (this.progress.willHandOver) throw new HandoverRequest();
        return;
      }
      const waited = Date.now() - startedAt;
      if (waited >= viewerTimeoutMs && this.viewerSeenAt < startedAt) throw new StepError("Needs the user, but nobody has the live view open; open the address from `watch` for them");
      if (waited >= responseTimeoutMs) throw new Interruption(`The user did not respond within ${responseTimeoutMs} ms`);
      await sleep(RESPONSE_POLL_MS);
    }
  }

  throwIfStopped(): void {
    if (this.stopSignal.aborted) throw new StopRequest("Stopped by the user");
  }

  throwIfInterrupted(): void {
    this.throwIfStopped();
    if (this.progress.phase === "paused" || this.progress.willHandOver || this.isCurrentBlocked) throw new PauseRequest("Paused by the user");
  }

  private get hasLeftTab(): boolean {
    return this.progress.phase === "paused" && this.tabInputAt !== undefined && Date.now() - this.tabInputAt >= this.settings.handBackMs;
  }

  private pause(): void {
    if (this.progress.phase === "running") this.progress.phase = "paused";
  }

  private resume(answer = ""): void {
    this.answer = answer;
    this.tabInputAt = undefined;
    this.progress.question = undefined;
    this.progress.phase = "running";
  }

  private block(index: number): void {
    const state = this.progress.states[index];
    const isAwaitingAnswer = state === "active" && this.progress.phase === "asking";
    if (!isAwaitingAnswer && (state === "waiting" || state === "active")) this.progress.states[index] = "blocked";
  }

  private allow(index: number): void {
    if (this.isBlocked(index) && index >= this.current) this.progress.states[index] = "waiting";
  }
}
