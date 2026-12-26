import type { Session } from "../browser/session.js";
import type { Lookup, Target } from "../page/page-api.js";
import { poll } from "../shared/time.js";
import { StepError, type ReportData } from "./report.js";
import type { RunControl } from "./run-control.js";
import type { Step } from "./steps.js";

type StepName = Step extends infer S ? (S extends unknown ? keyof S : never) : never;
type StepInput<K extends StepName> = Extract<Step, Record<K, unknown>>[K];
export type StepContext = { data: ReportData; control: RunControl };
type StepHandlers = { [K in StepName]: (session: Session, input: StepInput<K>, context: StepContext) => Promise<void> };

const LOOKUP_PROBLEMS: Record<Exclude<Lookup["status"], "found">, string> = {
  missing: "not found",
  ambiguous: "matches more than one element; add `nth` or be more specific",
  disabled: "is disabled or read-only",
  covered: "is covered by another element",
  unsupported: "does not support this action",
  "option-missing": "does not have that option",
};

const FINAL_STATUSES: Lookup["status"][] = ["found", "ambiguous", "unsupported"];

async function locate(session: Session, target: Target, lookUp: () => Promise<Lookup>): Promise<Lookup> {
  const { elementTimeoutMs, pollIntervalMs } = session.settings.timing;
  const lookup = await poll(lookUp, {
    until: ({ status }) => FINAL_STATUSES.includes(status),
    timeoutMs: elementTimeoutMs,
    intervalMs: pollIntervalMs,
  });
  if (lookup.status !== "found") {
    throw new StepError(`${JSON.stringify(target)} ${LOOKUP_PROBLEMS[lookup.status]}`, lookup.candidates);
  }
  return lookup;
}

const handlers: StepHandlers = {
  goto: (session, url) => session.navigate(url),

  async click(session, target) {
    const { x, y } = await locate(session, target, () => session.callPage("prepareClick", target));
    await session.click(x!, y!);
  },

  async type(session, { text, ...target }) {
    const { assigned } = await locate(session, target, () => session.callPage("prepareType", target, text));
    if (!assigned) await session.replaceSelection(text);
    const actual = await session.callPage("typedValueMismatch", text);
    if (actual !== null) session.monitor.addNote(`Field "${target.field}" now contains "${actual}", not the typed text`);
  },

  async select(session, { option, ...target }) {
    await locate(session, target, () => session.callPage("selectOption", target, option));
    await session.settle();
  },

  async wait(session, { text, element, url, timeoutMs = session.settings.timing.waitTimeoutMs }) {
    const isMet = async () => {
      if (text) return session.callPage("hasText", text);
      if (element) return session.callPage("hasElement", element);
      return (await session.location()).url.includes(url!);
    };
    const met = await poll(isMet, { until: Boolean, timeoutMs, intervalMs: session.settings.timing.pollIntervalMs });
    if (!met) throw new StepError(`Waited ${timeoutMs} ms but this did not appear: ${JSON.stringify(text ?? element ?? url)}`);
  },

  async read(session, { name, ...request }, { data }) {
    const { elementTimeoutMs, pollIntervalMs } = session.settings.timing;
    const value = await poll(() => session.callPage("read", request), {
      until: (content) => content !== null,
      timeoutMs: elementTimeoutMs,
      intervalMs: pollIntervalMs,
    });
    if (value === null) throw new StepError(`Nothing to read for ${JSON.stringify(request)}`);
    data[name] = value;
  },

  ask: (_session, { question, name }, { control }) => control.ask(question, name),
};

export function executeStep(session: Session, step: Step, context: StepContext): Promise<void> {
  const [name, input] = Object.entries(step)[0] as [StepName, never];
  return handlers[name](session, input, context);
}
