import type { Session } from "../browser/session.js";
import { Interruption } from "../shared/interruption.js";
import { fillPlaceholders } from "../shared/placeholders.js";
import { loadRows, saveResults, type RowResult } from "./input-rows.js";
import { performAll, type Perform } from "./nested-steps.js";
import { StepError, type AttemptReport, type ReportData } from "./report.js";
import type { AttemptGroup, RunControl } from "./run-control.js";
import type { StepContext } from "./step-handlers.js";
import { addressOf, canReadTogether, readsOnePage, readTogether } from "./read-together.js";
import { startsFresh, type RepeatInput, type Step } from "./steps.js";

const MAX_UNFIT_ATTEMPTS = 2;
const COVERED = /^Step \d+: \{.*\} is covered by another element/;
const FIRST_CONTROL_MISSING = /^Step 1: \{.*\} not found/;

type Try = { index: number; value?: string | Record<string, string>; steps: Step[] };
type TryResult = { data: ReportData; reason?: string };

async function findFailure(session: Session, steps: Step[], context: StepContext, perform: Perform): Promise<string | undefined> {
  try {
    await performAll(session, steps, context, perform);
    return undefined;
  } catch (error) {
    if (error instanceof Interruption || context.control.userActivity?.operatedBrowser) throw error;
    return (error as Error).message;
  }
}

const asCells = (data: ReportData): RowResult => Object.fromEntries(Object.entries(data).map(([name, content]) => [name, [content].flat().join(" | ")]));

export async function repeatSteps(session: Session, { steps, times, values, from, only, waitMs = 0, lookupOnly = false }: RepeatInput, context: StepContext, run: Perform): Promise<void> {
  const { control } = context;
  const rows = from === undefined ? undefined : await loadRows(session, from, steps);
  const inputs = rows ?? values ?? Array<undefined>(times!).fill(undefined);
  const chosen = [...inputs.entries()].filter(([index]) => only?.includes(index + 1) ?? true);
  if (!chosen.length) throw new StepError(`There are only ${inputs.length} attempts, none of those in \`only\``);
  const group = control.beginAttempts(chosen.length);
  const results: RowResult[] = [];
  const tries = chosen.map(([index, value]) => ({ index, value, steps: fillPlaceholders(steps, { attempt: String(index + 1), ...(typeof value === "string" ? { value } : value) }) }));
  let unfitInARow = 0;
  let lastCovered: string | undefined;
  let abandoned = "";

  async function perform(attempt: Try, tab: Session, lane: RunControl): Promise<TryResult> {
    const data: ReportData = {};
    lane.announceCurrent();
    tab.errors.prepareStep(group.step, attempt.index + 1);
    return { data, reason: await findFailure(tab, attempt.steps, { ...context, control: lane, data, isTrial: true }, run) };
  }

  function note({ index, value }: Try, { data, reason }: TryResult): void {
    const attempt = index + 1;
    if (reason === undefined) group.passed++;
    else group.failures.push({ attempt, value: rows ? undefined : value, reason });
    if (rows) results.push({ ...rows[index], ...asCells(data), "tekmil row": String(attempt), "tekmil result": reason ?? "done" });
    else if (Object.keys(data).length) group.data.push({ attempt, ...data });
  }

  try {
    if (!waitMs && (lookupOnly || tries.every((attempt) => readsOnePage(attempt.steps))) && canReadTogether(session, control, tries.map((attempt) => addressOf(attempt.steps)), lookupOnly)) {
      const read = await readTogether(session, control, tries.map((attempt) => ({
        address: addressOf(attempt.steps),
        read: (tab, lane) => perform(attempt, tab, lane),
        errorOf: ({ reason }: TryResult) => reason,
      })));
      control.earlierErrors.push(...read.errors);
      tries.forEach((attempt, position) => { if (read.results[position]) note(attempt, read.results[position]); });
    } else for (const current of tries) {
      const { index } = current;
      if (index > chosen[0][0]) await control.rest(waitMs);
      const attempt = index + 1;
      const result = await perform(current, session, control);
      const { reason } = result;
      unfitInARow = reason !== undefined && FIRST_CONTROL_MISSING.test(reason) && !startsFresh(steps) ? unfitInARow + 1 : 0;
      note(current, result);
      const covered = reason === undefined ? undefined : COVERED.exec(reason)?.[0];
      if (covered && covered === lastCovered && attempt < chosen.at(-1)![0] + 1) {
        abandoned = `; stopped after attempt ${attempt} because the same element is covered every time: ${reason}`;
        break;
      }
      lastCovered = covered;
      if (unfitInARow === MAX_UNFIT_ATTEMPTS && attempt < chosen.at(-1)![0] + 1) {
        abandoned = `; stopped after attempt ${attempt} because the open page no longer fits the first step: start the steps with goto`;
        break;
      }
    }
  } finally {
    if (results.length) group.results = await saveResults(session, from!, results);
  }
  if (group.failures.length) throw new StepError(`${group.failures.length} of ${group.total} attempts failed${abandoned}`);
}

export function describeAttempts({ attemptGroups }: RunControl, maxFailed: number): AttemptReport[] {
  return attemptGroups.map(({ step, total, passed, failures, data, results }: AttemptGroup) => ({
    step: step + 1,
    passed,
    total,
    ...(failures.length && { failed: failures.slice(0, maxFailed) }),
    ...(failures.length > maxFailed && { moreFailed: failures.length - maxFailed }),
    ...(data.length && { data }),
    ...(results && { results }),
  }));
}
