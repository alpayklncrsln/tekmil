import type { Session } from "../browser/session.js";
import { BotWall } from "../browser/bot-wall.js";
import { Interruption } from "../shared/interruption.js";
import { sleep } from "../shared/time.js";
import { collectErrors, type ErrorEntry } from "./diagnostics.js";
import type { RunControl } from "./run-control.js";
import type { Step } from "./steps.js";

export type Reading<T> = { address: string; read(session: Session, control: RunControl): Promise<T>; errorOf(result: T): unknown };

const DATA_KINDS = ["read", "script", "collect"];
const QUIET_KINDS = [...DATA_KINDS, "wait", "expect", "scroll"];
const CONDITION_KINDS = ["screen", "network", "mock", "environment", "login", "passkey", "clipboard", "socket"];

const isAny = (step: Step, kinds: string[]) => kinds.some((kind) => kind in step);

const setsConditions = (step: Step): boolean =>
  isAny(step, CONDITION_KINDS) || ("repeat" in step && step.repeat.steps.some(setsConditions)) || ("when" in step && step.when.steps.some(setsConditions));

const changesNothing = (step: Step): boolean =>
  ("repeat" in step ? step.repeat.steps.every(changesNothing) : "goto" in step || isAny(step, QUIET_KINDS));

const hostHere = async (session: Session) => hostOf((await session.location().catch(() => ({ url: "" }))).url);

export async function noteEffects(session: Session, step: Step, perform: () => Promise<void>): Promise<void> {
  if (setsConditions(step)) session.hasConditions = true;
  if (changesNothing(step)) return perform();
  session.actedHosts.add(await hostHere(session));
  try {
    await perform();
  } finally {
    session.actedHosts.add(await hostHere(session));
  }
}

export function readsOnePage([first, ...rest]: Step[]): boolean {
  return first !== undefined && "goto" in first && rest.some((step) => isAny(step, DATA_KINDS)) && rest.every((step) => isAny(step, QUIET_KINDS));
}

const hostOf = (address: string) => (URL.canParse(address) ? new URL(address).host : "");

export type PageReading = { from: number; address: string; steps: Step[] };

export const addressOf = ([first]: Step[]): string => ("goto" in first ? first.goto : "");

export function splitByPage(steps: Step[], from: number): PageReading[] {
  const pages: PageReading[] = [];
  for (let start = from; start < steps.length;) {
    const next = steps.findIndex((step, index) => index > start && "goto" in step);
    const page = steps.slice(start, next < 0 ? steps.length : next);
    if (!readsOnePage(page)) break;
    pages.push({ from: start, address: addressOf(page), steps: page });
    start += page.length;
  }
  return pages;
}

const TOO_MANY_VISITS = [429, 503];
const REST_MS = 2_000;

const isOverwhelmed = ({ monitor }: Session) => TOO_MANY_VISITS.includes(monitor.mainResponse?.status ?? 0);

const deservesAnotherTry = (error: unknown) => error !== undefined && !(error instanceof Interruption) && !(error instanceof BotWall);

export function canReadTogether(session: Session, control: RunControl, addresses: string[], isLookup = false): boolean {
  const mayHaveChanged = (host: string) => !isLookup && session.actedHosts.has(host);
  return addresses.length > 1 && (isLookup || new Set(addresses).size === addresses.length) && session.settings.parallel.pages > 1 && session.canOpenSiblings && !control.takesPictures
    && addresses.map(hostOf).every((host) => host !== "" && !mayHaveChanged(host));
}

export async function readTogether<T>(session: Session, control: RunControl, readings: Reading<T>[]): Promise<{ results: T[]; errors: ErrorEntry[] }> {
  const results = Array<T>(readings.length);
  const errors: ErrorEntry[] = [];
  const last = readings.length - 1;
  const doubtful = new Set<number>();
  const overwhelmed = new Set<string>();
  const firstVisits = new Map<string, Promise<void>>();
  const waiting = [...readings.keys()].slice(1, -1);
  const hasFailed = (index: number) => readings[index].errorOf(results[index]) !== undefined;

  async function perform(index: number, tab: Session): Promise<void> {
    results[index] = await readings[index].read(tab, control.createLane());
  }

  async function visit(index: number, tab: Session): Promise<void> {
    const host = hostOf(readings[index].address);
    const firstVisit = firstVisits.get(host);
    if (firstVisit) await firstVisit;
    const reading = perform(index, tab);
    if (!firstVisit && !session.visitedHosts.has(host)) firstVisits.set(host, reading.catch(() => {}));
    await reading;
    if (!isOverwhelmed(tab)) return;
    overwhelmed.add(host);
    doubtful.add(index);
  }

  async function work(tab: Session): Promise<void> {
    for (let index = waiting.shift(); index !== undefined; index = waiting.shift()) {
      await visit(index, tab);
      if (tab === session) continue;
      const found = await collectErrors(tab);
      const notes = tab.monitor.takeNotes();
      if (deservesAnotherTry(readings[index].errorOf(results[index]))) doubtful.add(index);
      if (!doubtful.has(index)) {
        errors.push(...found);
        notes.forEach((note) => session.monitor.addNote(note));
      }
    }
  }

  async function workBeside(): Promise<void> {
    const tab = await session.openSibling();
    try {
      await work(tab);
    } finally {
      await tab.close();
    }
  }

  async function workHere(): Promise<void> {
    await visit(0, session);
    await work(session);
    await visit(last, session);
  }

  const siblings = Math.min(session.settings.parallel.pages, readings.length) - 1;
  const outcomes = await Promise.allSettled([workHere(), ...Array.from({ length: siblings }, workBeside)]);
  const broken = outcomes.find((outcome) => outcome.status === "rejected");
  if (broken) throw broken.reason;
  readings.forEach(({ address }) => session.visitedHosts.add(hostOf(address)));
  overwhelmed.forEach((host) => session.actedHosts.add(host));
  for (const index of [...doubtful].sort((first, second) => first - second)) {
    if (overwhelmed.size) await sleep(REST_MS);
    await perform(index, session);
    if (hasFailed(index)) return { results, errors };
  }
  if (doubtful.size && !doubtful.has(last)) await session.navigate(readings[last].address);
  return { results, errors };
}
