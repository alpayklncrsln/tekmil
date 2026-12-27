import type { Session } from "../browser/session.js";
import { poll } from "../shared/time.js";
import { StepError } from "./report.js";

const MIN_SAVING = 80;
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

const countSame = (first: string[], second: string[]) => {
  const limit = Math.min(first.length, second.length);
  const different = first.slice(0, limit).findIndex((line, index) => line !== second[index]);
  return different < 0 ? limit : different;
};

export function omitRepeated(previous: string | undefined, view: string): string {
  if (!previous) return view;
  const [before, lines] = [previous.split("\n"), view.split("\n")];
  const top = countSame(before, lines);
  const bottom = countSame(before.slice(top).reverse(), lines.slice(top).reverse());
  const saved = [...lines.slice(0, top), ...lines.slice(lines.length - bottom)].join("\n").length;
  if (saved < MIN_SAVING) return view;
  return [
    ...(top ? [`… (first ${top} lines as in the last view)`] : []),
    ...lines.slice(top, lines.length - bottom),
    ...(bottom ? [`… (last ${bottom} lines as in the last view)`] : []),
  ].join("\n");
}
