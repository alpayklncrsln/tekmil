import type { Session } from "../browser/session.js";
import { HandoverRequest, PauseRequest } from "../shared/interruption.js";
import { describeAttempts } from "./attempts.js";
import { collectErrors, compareErrors, summarizeErrors } from "./diagnostics.js";
import { omitRepeated, readStableView } from "./page-view.js";
import { recordFailure, recordPage } from "./page-recorder.js";
import { MissingInput, StepError, type PageView, type Report, type ReportData } from "./report.js";
import { RunControl } from "./run-control.js";
import { addLateAnswer, onlyWatches } from "./late-answer.js";
import { canReadTogether, noteEffects, readTogether, splitByPage, type PageReading } from "./read-together.js";
import { executeStep, type StepContext } from "./step-handlers.js";
import { startsFresh, type Step } from "./steps.js";

const MAX_CHANGE_LENGTH = 160;
const WINDOW_KNOWN_LENGTH = 20;
const PAGELESS_KINDS = ["document", "reference", "request"];
const ANSWERING_KINDS = ["traffic", "console", "picture", "read", "collect", "script", "document"];

type Execution = { failedStep?: number; data: ReportData; isRestDone?: boolean; viewBeforeLastAction?: string; error?: unknown; interruption?: "handover" | "input" };

const startsOffPage = (steps: Step[]) => steps.every((step) => PAGELESS_KINDS.some((kind) => kind in step));

const endsStill = (steps: Step[]) => {
  const last = steps.at(-1)!;
  return "wait" in last && last.wait.stableMs !== undefined && !(last.wait.text ?? last.wait.element ?? last.wait.url ?? last.wait.message);
};

const isCausedByUser = (error: unknown, control: RunControl) =>
  error instanceof HandoverRequest || (error instanceof StepError && Boolean(control.userActivity?.operatedBrowser));

async function performStep(session: Session, step: Step, index: number, context: StepContext): Promise<void> {
  const { control } = context;
  control.enter(index);
  for (;;) {
    await control.waitUntilResumed();
    if (control.isBlocked(index)) return;
    control.begin(index);
    try {
      if (!("repeat" in step)) await control.holdForViewer();
      control.startClock();
      control.evidence?.begin(session, step, index);
      session.errors.prepareStep(index);
      await session.runGuarded(control, () => noteEffects(session, step, () => executeStep(session, step, context)));
      control.settle(index, "done");
      await control.finishEvidence();
      if (!("repeat" in step)) await recordPage(session, step, control);
      return;
    } catch (error) {
      if (!(error instanceof PauseRequest)) throw error;
    }
  }
}

type PageResult = { data: ReportData; failedAt?: number; error?: unknown };

async function readPage({ from, steps }: PageReading, session: Session, control: RunControl): Promise<PageResult> {
  const data: ReportData = {};
  for (const [offset, step] of steps.entries()) {
    try {
      await performStep(session, step, from + offset, { data, control });
    } catch (error) {
      return { data, failedAt: from + offset, error };
    }
  }
  return { data };
}

async function readPages(session: Session, pages: PageReading[], control: RunControl, execution: Execution): Promise<PageResult | undefined> {
  const { results, errors } = await readTogether(session, control, pages.map((page) => ({
    address: page.address,
    read: (tab, lane) => readPage(page, tab, lane),
    errorOf: ({ error }: PageResult) => error,
  })));
  session.lastView = undefined;
  control.earlierErrors.push(...errors);
  results.forEach(({ data }) => Object.assign(execution.data, data));
  const failures = results.filter(({ error }) => error !== undefined);
  failures.slice(1).forEach(({ failedAt }) => control.release(failedAt!));
  return failures[0];
}

async function completeAnswer(session: Session, control: RunControl, data: ReportData): Promise<void> {
  const { givenAnswer } = control;
  control.givenAnswer = undefined;
  if (givenAnswer) await addLateAnswer(session, givenAnswer, data);
}

async function execute(session: Session, steps: Step[], control: RunControl): Promise<Execution> {
  const execution: Execution = { data: {} };
  let readUntil = 0;
  for (const [index, step] of steps.entries()) {
    if (index < readUntil) continue;
    let failedAt = index;
    try {
      if (control.givenAnswer) {
        control.givenAnswer.isLast = false;
        if (!onlyWatches(step)) await completeAnswer(session, control, execution.data);
      }
      if ("goto" in step || "repeat" in step) execution.viewBeforeLastAction = undefined;
      const pages = "goto" in step ? splitByPage(steps, index) : [];
      if (canReadTogether(session, control, pages.map(({ address }) => address))) {
        const { from, steps: { length } } = pages.at(-1)!;
        readUntil = from + length;
        const failure = await readPages(session, pages, control, execution);
        if (!failure) continue;
        failedAt = failure.failedAt!;
        execution.isRestDone = true;
        throw failure.error;
      }
      if ("click" in step || "select" in step || "press" in step) execution.viewBeforeLastAction = await session.callPage("snapshot");
      await performStep(session, step, index, { data: execution.data, control });
    } catch (error) {
      const interruption = isCausedByUser(error, control) ? "handover" : error instanceof MissingInput ? "input" : undefined;
      if (interruption) control.release(failedAt);
      else control.settle(failedAt, "failed");
      if (control.evidence) await control.finishEvidence().catch(() => {});
      await recordFailure(session, steps[failedAt], control, error, control.progress.states[failedAt]);
      return { ...execution, failedStep: failedAt + 1, error, interruption };
    }
  }
  await completeAnswer(session, control, execution.data);
  return execution;
}

function findChanges(before: string, after: string, limit: number): string[] {
  const known = new Set(before.split("\n"));
  return after.split("\n")
    .filter((line) => !known.has(line) && !line.startsWith("… (truncated"))
    .slice(0, limit)
    .map((line) => (line.length > MAX_CHANGE_LENGTH ? `${line.slice(0, MAX_CHANGE_LENGTH)}…` : line));
}

function describeRest({ progress: { states } }: RunControl): string {
  const remaining = states.flatMap((state, index) => (state === "done" || state === "blocked" ? [] : [index + 1]));
  return `; send only step ${remaining.join(", ")} again, starting with its goto: the others are done and in this report`;
}

function describeFailure({ error, failedStep, isRestDone }: Execution, control: RunControl): Pick<Report, "reason" | "candidates"> {
  if (!error) return {};
  const candidates = error instanceof StepError && error.candidates?.length ? error.candidates : undefined;
  return { reason: `Step ${failedStep}: ${(error as Error).message}${isRestDone ? describeRest(control) : ""}`, ...(candidates && { candidates }) };
}

async function describePage(session: Session, execution: Execution, goesOn: boolean, endsWithAnswer: boolean, failedOffPage: boolean, isAlreadyStill: boolean, includeView?: boolean): Promise<Pick<Report, "view" | "changes">> {
  if (session.isCrashed) return {};
  const { view: viewMode, maxChangedLines } = session.settings.report;
  if (execution.interruption || (includeView ?? (viewMode === "always" || (viewMode === "onFailure" && Boolean(execution.error) && !failedOffPage)))) {
    const view = isAlreadyStill ? await session.callPage("snapshot") : await readStableView(session);
    const known = goesOn ? session.lastView : undefined;
    session.lastView = view;
    return { view: omitRepeated(known, view) };
  }
  if (execution.viewBeforeLastAction === undefined || endsWithAnswer) return {};
  const changes = findChanges(execution.viewBeforeLastAction, await session.callPage("snapshot"), maxChangedLines);
  return changes.length ? { changes } : {};
}

async function noteOpenWindow(session: Session, reported: unknown): Promise<void> {
  if (session.isCrashed) return;
  const text = await session.callPage("openWindow").catch(() => null);
  if (text && !JSON.stringify(reported).includes(JSON.stringify(text.slice(0, WINDOW_KNOWN_LENGTH)).slice(1, -1))) {
    session.monitor.addNote(`A window is open on the page and waits for an answer: ${text}`);
  }
}

async function describeErrors(session: Session, control: RunControl): Promise<Pick<Report, "errors" | "moreErrors" | "sinceLastRun">> {
  const { maxReported } = session.settings.errors;
  control.errors = [...control.earlierErrors, ...await collectErrors(session)].sort((first, second) => (first.step ?? -1) - (second.step ?? -1));
  control.comparison = compareErrors(control.previousErrors, control.errors, control.progress.states);
  const { errors, comparison } = control;
  return {
    ...(errors.length && { errors: summarizeErrors(errors.slice(0, maxReported), session.reportedErrors, (await session.location()).url) }),
    ...(errors.length > maxReported && { moreErrors: errors.length - maxReported }),
    ...(comparison && { sinceLastRun: comparison }),
  };
}

export function runTask(
  session: Session,
  steps: Step[],
  includeView?: boolean,
  control = new RunControl(steps.length, session.settings.control),
  continues = false,
): Promise<Report> {
  return session.enqueue(async () => {
    session.monitor.takeNotes();
    session.monitor.answerNextDialog(undefined);
    session.errors.beginRun();
    if (!continues) session.log.clear();
    session.sources.forget();
    if (startsFresh(steps)) await session.resetConditions();
    session.onUserInput = (changesPage) => control.noteTabInput(changesPage);
    const earlierView = session.lastView;
    control.film?.start(session);
    const execution = await execute(session, steps, control).finally(() => control.film?.stop(session));
    session.onUserInput = undefined;
    control.finish();
    const errors = await describeErrors(session, control);
    const { data, error, interruption } = execution;
    const page = await describePage(session, execution, continues || !startsFresh(steps) || session.lastView !== earlierView, ANSWERING_KINDS.some((kind) => kind in steps.at(-1)!), PAGELESS_KINDS.some((kind) => kind in (steps[(execution.failedStep ?? 0) - 1] ?? {})), !error && endsStill(steps), includeView);
    if (!page.view && !startsOffPage(steps)) await noteOpenWindow(session, [data, page.changes]);
    const location = await session.location();
    const attempts = describeAttempts(control, session.settings.report.maxFailedAttempts);
    const notes = session.monitor.takeNotes();
    return {
      status: interruption ?? (error ? "stopped" : "done"),
      progress: `${control.completed}/${steps.length}`,
      user: control.userActivity,
      ...describeFailure(execution, control),
      ...location,
      ...(Object.keys(data).length && { data }),
      ...(attempts.length && { attempts }),
      ...(notes.length && { notes }),
      ...errors,
      ...page,
    };
  });
}

export function viewPage(session: Session): Promise<PageView> {
  return session.enqueue(async () => {
    session.lastView = await readStableView(session);
    return { ...(await session.location()), view: session.lastView };
  });
}
