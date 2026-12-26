import type { Session } from "../browser/session.js";
import { HandoverRequest, PauseRequest } from "../shared/interruption.js";
import { poll } from "../shared/time.js";
import { StepError, type PageView, type Report, type ReportData } from "./report.js";
import { RunControl } from "./run-control.js";
import { executeStep, type StepContext } from "./step-handlers.js";
import type { Step } from "./steps.js";

const MAX_CHANGE_LENGTH = 160;

type Execution = { failedStep?: number; data: ReportData; viewBeforeLastAction?: string; error?: unknown; isHandover?: boolean };

const isCausedByUser = (error: unknown, control: RunControl) =>
  error instanceof HandoverRequest || (error instanceof StepError && Boolean(control.userActivity?.operatedBrowser));

async function recordPage(session: Session, index: number, control: RunControl): Promise<void> {
  try {
    control.pagesAfterSteps.set(index, { ...(await session.location()), view: await session.callPage("snapshot") });
  } catch {
    control.pagesAfterSteps.delete(index);
  }
}

async function performStep(session: Session, step: Step, index: number, context: StepContext): Promise<void> {
  const { control } = context;
  control.enter(index);
  for (;;) {
    await control.waitUntilResumed();
    if (control.isBlocked(index)) return;
    control.begin(index);
    try {
      await control.holdForViewer();
      await session.runGuarded(control, () => executeStep(session, step, context));
      control.settle(index, "done");
      await recordPage(session, index, control);
      return;
    } catch (error) {
      if (!(error instanceof PauseRequest)) throw error;
    }
  }
}

async function execute(session: Session, steps: Step[], control: RunControl): Promise<Execution> {
  const execution: Execution = { data: {} };
  for (const [index, step] of steps.entries()) {
    try {
      if ("goto" in step) execution.viewBeforeLastAction = undefined;
      if ("click" in step || "select" in step) execution.viewBeforeLastAction = await session.callPage("snapshot");
      await performStep(session, step, index, { data: execution.data, control });
    } catch (error) {
      const isHandover = isCausedByUser(error, control);
      if (isHandover) control.release(index);
      else control.settle(index, "failed");
      return { ...execution, failedStep: index + 1, error, isHandover };
    }
  }
  return execution;
}

function findChanges(before: string, after: string, limit: number): string[] {
  const known = new Set(before.split("\n"));
  return after.split("\n")
    .filter((line) => !known.has(line))
    .slice(0, limit)
    .map((line) => (line.length > MAX_CHANGE_LENGTH ? `${line.slice(0, MAX_CHANGE_LENGTH)}…` : line));
}

function describeFailure({ error, failedStep }: Execution): Pick<Report, "reason" | "candidates"> {
  if (!error) return {};
  const candidates = error instanceof StepError && error.candidates?.length ? error.candidates : undefined;
  return { reason: `Step ${failedStep}: ${(error as Error).message}`, ...(candidates && { candidates }) };
}

async function readStableView(session: Session): Promise<string> {
  const { viewStableMs, viewTimeoutMs } = session.settings.timing;
  let previous: string | undefined;
  return poll(() => session.callPage("snapshot"), {
    until: (view) => {
      const isStable = view !== "" && view === previous;
      previous = view;
      return isStable;
    },
    timeoutMs: viewTimeoutMs,
    intervalMs: viewStableMs,
  });
}

async function describePage(session: Session, execution: Execution, includeView?: boolean): Promise<Pick<Report, "view" | "changes">> {
  const { view: viewMode, maxChangedLines } = session.settings.report;
  if (execution.isHandover || (includeView ?? (viewMode === "always" || (viewMode === "onFailure" && Boolean(execution.error))))) {
    return { view: await readStableView(session) };
  }
  if (execution.viewBeforeLastAction === undefined) return {};
  const changes = findChanges(execution.viewBeforeLastAction, await session.callPage("snapshot"), maxChangedLines);
  return changes.length ? { changes } : {};
}

export function runTask(
  session: Session,
  steps: Step[],
  includeView?: boolean,
  control = new RunControl(steps.length, session.settings.control),
): Promise<Report> {
  return session.enqueue(async () => {
    session.monitor.takeNotes();
    const execution = await execute(session, steps, control);
    control.finish();
    const { data, error, isHandover } = execution;
    const page = await describePage(session, execution, includeView);
    const location = await session.location();
    const notes = session.monitor.takeNotes();
    return {
      status: isHandover ? "handover" : error ? "stopped" : "done",
      progress: `${control.completed}/${steps.length}`,
      user: control.userActivity,
      ...describeFailure(execution),
      ...location,
      ...(Object.keys(data).length && { data }),
      ...(notes.length && { notes }),
      ...page,
    };
  });
}

export function viewPage(session: Session): Promise<PageView> {
  return session.enqueue(async () => ({ ...(await session.location()), view: await readStableView(session) }));
}
