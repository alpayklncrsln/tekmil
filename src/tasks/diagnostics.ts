import type { ErrorOrigin, PageError } from "../browser/error-monitor.js";
import type { Session } from "../browser/session.js";
import { maskSecrets } from "../shared/mask.js";
import { sleep } from "../shared/time.js";
import type { ErrorComparison } from "./report.js";
import type { StepState } from "./run-control.js";

export type ErrorEntry = ErrorOrigin & { text: string; location?: string; count: number; details: string };

const MAX_FRAMES = 8;
const MAX_BODY_LENGTH = 1_000;
const LOCATE_TIMEOUT_MS = 2_000;
const REPEATED_LENGTH = 60;

const shorten = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit)}…` : text);
const isLibraryCode = (location: string) => /(^|\/)node_modules\//.test(location);
const describeKey = ({ text }: ErrorEntry) => text.replace(/\d+/g, "#");

async function describeError(session: Session, { text, frames, step, attempt, body }: PageError, count: number): Promise<ErrorEntry> {
  const locating = Promise.all(frames.filter(({ url }) => url).slice(0, MAX_FRAMES)
    .map(async (frame) => ({ name: frame.functionName, location: await session.sources.locate(frame) })));
  const located = await Promise.race([locating, sleep(LOCATE_TIMEOUT_MS).then(() => [])]);
  const own = located.find(({ location }) => !isLibraryCode(location)) ?? located[0];
  const message = maskSecrets(text);
  const details = [
    message,
    ...located.map(({ name, location }) => `  at ${name ? `${name} ` : ""}${location}`),
    ...(body ? [`Response: ${shorten(maskSecrets(body), MAX_BODY_LENGTH)}`] : []),
  ].join("\n");
  return { step, attempt, text: shorten(message, session.settings.errors.maxTextLength), location: own?.location, count, details };
}

export async function collectErrors(session: Session): Promise<ErrorEntry[]> {
  const { enabled, pendingRequestWaitMs } = session.settings.errors;
  if (!enabled) return [];
  const groups = Map.groupBy(await session.errors.takeErrors(pendingRequestWaitMs), ({ text, frames: [frame] }) => JSON.stringify([text, frame?.url, frame?.line, frame?.column]));
  return Promise.all([...groups.values()].map((group) => describeError(session, group[0], group.length)));
}

const siteOf = (host: string) => (/^[\d.:[\]]+$/.test(host) ? host.replace(/:\d+$/, "") : host.replace(/:\d+$/, "").split(".").slice(-2).join("."));

function findForeignHost({ text }: ErrorEntry, pageUrl: string): string | undefined {
  const host = /^[A-Z]+ https?:\/\/([^/\s]+)\S* failed: /.exec(text)?.[1];
  return host && URL.canParse(pageUrl) && siteOf(host) !== siteOf(new URL(pageUrl).host) ? host : undefined;
}

export function summarizeErrors(entries: ErrorEntry[], reported: Set<string>, pageUrl: string): string[] {
  const foreign = entries.flatMap((entry, index) => {
    const host = findForeignHost(entry, pageUrl);
    return host ? [`#${index + 1} ${host}`] : [];
  });
  return [...summarizeOwnErrors(entries, reported, pageUrl), ...(foreign.length ? [`other sites that could not be reached: ${foreign.join(", ")}`] : [])];
}

function summarizeOwnErrors(entries: ErrorEntry[], reported: Set<string>, pageUrl: string): string[] {
  return entries.flatMap((entry, index) => {
    if (findForeignHost(entry, pageUrl)) return [];
    const key = describeKey(entry);
    const isKnown = reported.has(key);
    reported.add(key);
    return summarizeError(isKnown ? { ...entry, text: `again: ${shorten(entry.text, REPEATED_LENGTH)}`, location: undefined } : entry, index);
  });
}

function summarizeError({ step, attempt, text, location, count }: ErrorEntry, index: number): string {
  const origin = step === undefined ? "before step 1" : `step ${step + 1}${attempt ? ` attempt ${attempt}` : ""}`;
  return `#${index + 1} ${origin}: ${text}${location ? ` (${location})` : ""}${count > 1 ? ` ×${count}` : ""}`;
}

export function compareErrors(previous: ErrorEntry[], current: ErrorEntry[], states: StepState[]): ErrorComparison | undefined {
  if (!previous.length) return undefined;
  const currentKeys = new Set(current.map(describeKey));
  const previousKeys = new Set(previous.map(describeKey));
  const gone = previous.filter((entry) => !currentKeys.has(describeKey(entry)));
  const isChecked = ({ step }: ErrorEntry) => step === undefined || states[step] === "done";
  return {
    fixed: gone.filter(isChecked).length,
    remaining: current.filter((entry) => previousKeys.has(describeKey(entry))).length,
    new: current.filter((entry) => !previousKeys.has(describeKey(entry))).length,
    ...(gone.some((entry) => !isChecked(entry)) && { notReached: gone.filter((entry) => !isChecked(entry)).length }),
  };
}
