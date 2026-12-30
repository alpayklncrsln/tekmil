import type { Session } from "../browser/session.js";
import { poll } from "../shared/time.js";
import { StepError } from "./report.js";

const LOADING = /^(?:loading|yükleniyor|please wait|lütfen bekleyin)\s*(?:…|\.{3})?$|(?:^|\]\s*)[^[\]\n]{0,60}(?:loading|searching|[iu]yor)\s*(?:…|\.{3})$/m;
const UNFINISHED = /^(?:[^\[\]]{1,60}(?:…|\.{3})|.*(?:…|\.{3}) \(disabled\)\].*)$/;
const fold = (text: string) => text.replace(/[İIı]/g, "i").toLowerCase();
export const LONGEST_REQUEST_MS = 5_000;
const LOADING_WAIT_MS = 3_000;

export function loadingGate(): (view: string) => boolean {
  const startedAt = Date.now();
  return (view) => !LOADING.test(fold(view)) || Date.now() - startedAt >= LOADING_WAIT_MS;
}

export async function readStableView(session: Session): Promise<string> {
  const { viewStableMs, viewTimeoutMs } = session.settings.timing;
  let previous: string | undefined;
  const isLoaded = loadingGate();
  return poll(() => session.callPage("snapshot"), {
    until: (view) => {
      const isStable = view !== "" && view === previous && isLoaded(view) && !session.errors.isAwaitingAnswer(viewTimeoutMs);
      previous = view;
      return isStable;
    },
    timeoutMs: viewTimeoutMs,
    intervalMs: viewStableMs,
  });
}

export async function awaitAnswers(session: Session): Promise<void> {
  const { viewTimeoutMs, pollIntervalMs: intervalMs } = session.settings.timing;
  const hasPending = async () => session.errors.isAwaitingAnswer(viewTimeoutMs) || LOADING.test(fold(await session.callPage("snapshot")));
  const wasPending = await hasPending().catch(() => true);
  if (!wasPending) return;
  await poll(hasPending, { until: (isPending) => !isPending, timeoutMs: viewTimeoutMs, intervalMs });
  await session.finishDrawing();
}

export function watchQuiet(session: Session): () => Promise<number> {
  let previous: string | undefined;
  let since = session.now();
  const isLoaded = loadingGate();
  return async () => {
    const view = await session.callPage("snapshot");
    const isQuiet = view !== "" && view === previous && !session.monitor.loading && !session.errors.isAwaitingAnswer(LONGEST_REQUEST_MS) && isLoaded(view);
    previous = view;
    if (!isQuiet) since = session.now();
    return session.now() - since;
  };
}

const linesOf = (view: string) => view.split("\n");

export function newLines(before: string, after: string): string {
  const known = linesOf(before);
  return linesOf(after).filter((line) => {
    const index = known.indexOf(line);
    if (index >= 0) known.splice(index, 1);
    return index < 0;
  }).join("\n");
}

export async function readAnswer(session: Session, before: string, refusedBefore = session.monitor.refusedDialogs.length): Promise<{ answer: string; view: string }> {
  const { waitTimeoutMs, pollIntervalMs, answerStableMs } = session.settings.timing;
  let previous: string | undefined;
  let isSettled = false;
  let changedAt: number | undefined;
  let sameSince = 0;
  const startedAt = session.now();
  const refusal = () => session.monitor.refusedDialogs[refusedBefore];
  const isFinished = (view: string) => {
    const added = linesOf(newLines(before, view)).filter(Boolean);
    const unfinished = added.filter((line) => UNFINISHED.test(line));
    return unfinished.length === 0 || (unfinished.length < added.length && session.now() - changedAt! >= LOADING_WAIT_MS);
  };
  const after = await poll(() => session.callPage("snapshot"), {
    until: (view) => {
      if (view !== before) changedAt ??= session.now();
      if (view !== previous) sameSince = session.now();
      isSettled = view !== "" && view !== before && session.now() - sameSince >= answerStableMs && isFinished(view) && !session.errors.isAwaitingAnswer(LONGEST_REQUEST_MS);
      previous = view;
      return isSettled || (view === before && refusal() !== undefined && session.now() - startedAt >= answerStableMs);
    },
    timeoutMs: waitTimeoutMs,
    intervalMs: pollIntervalMs,
    now: session.now,
  });
  const answer = newLines(before, after);
  if (after === before && refusal() !== undefined) throw new StepError(`The page asked ${JSON.stringify(refusal())} and was answered no, so it did nothing; to accept, send {"dialog":{"accept":true}} and then this step again`);
  if (after === before) throw new StepError(`The page did not change within ${waitTimeoutMs} ms after the click`);
  return { view: after, answer: isSettled ? answer || "(only removed text)" : `${answer}\n(the page was still working after ${waitTimeoutMs} ms)` };
}

type Segment = { isKnown: boolean; shown: string[]; gone: number };

function measureCommon(before: string[], after: string[]): Uint32Array[] {
  const lengths = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1));
  for (let row = before.length - 1; row >= 0; row--) {
    for (let column = after.length - 1; column >= 0; column--) {
      lengths[row][column] = before[row] === after[column] ? lengths[row + 1][column + 1] + 1 : Math.max(lengths[row + 1][column], lengths[row][column + 1]);
    }
  }
  return lengths;
}

function splitByChange(before: string[], after: string[]): Segment[] {
  const common = measureCommon(before, after);
  const segments: Segment[] = [];
  for (let row = 0, column = 0; row < before.length || column < after.length;) {
    const isKnown = row < before.length && before[row] === after[column];
    const isGone = !isKnown && (column === after.length || (row < before.length && common[row + 1][column] >= common[row][column + 1]));
    if (segments.at(-1)?.isKnown !== isKnown) segments.push({ isKnown, shown: [], gone: 0 });
    const segment = segments.at(-1)!;
    if (isGone) segment.gone++;
    else segment.shown.push(after[column++]);
    if (isKnown || isGone) row++;
  }
  return segments;
}

function renderSegment({ isKnown, shown, gone }: Segment, index: number, { length }: Segment[]): string[] {
  if (!isKnown) return gone > shown.length ? [...shown, `… (${gone} lines of the last view are gone here)`] : shown;
  const place = index === 0 ? "first " : index === length - 1 ? "last " : "";
  const note = `… (${place}${shown.length} lines as in the last view)`;
  return place || note.length < shown.join("\n").length ? [note] : shown;
}

export function omitRepeated(previous: string | undefined, view: string): string {
  if (!previous) return view;
  const shortened = splitByChange(linesOf(previous), linesOf(view)).flatMap(renderSegment).join("\n");
  return shortened.length < view.length ? shortened : view;
}
