import type { Session } from "../browser/session.js";
import type { Target, TargetMark } from "../page/page-api.js";
import type { Step } from "./steps.js";

export type RememberedTarget = { step: number; target: Target; mark: TargetMark };
export type Repair = { step: number; from: Target; to: Target };

const KINDS = ["button", "link", "field", "element", "selector"] as const;
const RISKY_NAME = /(?:^|[^\p{L}])(?:sil|kaldir|iptal|vazgeç|öde|satin|sipariş|onayla|abone|delete|remove|cancel|discard|pay|buy|order|purchase|subscribe|unsubscribe|confirm)/u;

const fold = (text: string) => text.replace(/[İIı]/g, "i").toLowerCase();
const nameOf = (target: Target) => KINDS.map((kind) => target[kind]).find((name) => name !== undefined) ?? "";
const pick = ({ near, nth, ...target }: Target): Target => ({ ...target, ...(near !== undefined && { near }), ...(nth !== undefined && { nth }) });
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function matches(value: Record<string, unknown>, target: Target): boolean {
  return [...KINDS, "near", "nth"].every((key) => value[key] === target[key as keyof Target]);
}

function renameKey(fields: Record<string, unknown>, from: string, to: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, content]) => [key === from ? to : key, content]));
}

function replaceIn(value: unknown, from: Target, to: Target): unknown {
  if (Array.isArray(value)) return value.map((item) => replaceIn(item, from, to));
  if (!isRecord(value)) return value;
  if (isRecord(value.fill)) return from.field === undefined || from.nth !== undefined || to.field === undefined || to.nth !== undefined || Object.hasOwn(value.fill, to.field) ? value : { ...value, fill: renameKey(value.fill, from.field, to.field) };
  if (matches(value, from)) {
    const { button, link, field, element, selector, near, nth, ...rest } = value;
    return { ...rest, ...to };
  }
  return Object.fromEntries(Object.entries(value).map(([key, content]) => [key, replaceIn(content, from, to)]));
}

export const replaceTarget = (step: Step, { from, to }: Pick<Repair, "from" | "to">): Step => replaceIn(step, from, to) as Step;

const isUsed = (step: Step | undefined, target: Target) => step !== undefined && JSON.stringify(replaceTarget(step, { from: target, to: { element: "" } })) !== JSON.stringify(step);
const isFillField = (step: Step | undefined, { field, nth }: Target) => step !== undefined && field !== undefined && nth === undefined && JSON.stringify(replaceTarget(step, { from: { field }, to: { field: "\u0000" } })) !== JSON.stringify(step);

const changesMeaning = (from: Target, to: Target) => RISKY_NAME.test(fold(nameOf(to))) && !RISKY_NAME.test(fold(nameOf(from)));

export class TargetMemory {
  readonly repairs: Repair[] = [];
  private seen = new Map<string, RememberedTarget>();

  constructor(private known: RememberedTarget[] = [], private offset = 0) {}

  async note(session: Session, index: number, target: Target): Promise<void> {
    const mark = await session.callPage("markOf", target).catch(() => null);
    if (mark) this.remember({ step: index - this.offset, target: pick(target), mark });
  }

  async repair(session: Session, index: number, step: Step, missing: Target): Promise<Step | undefined> {
    const number = index - this.offset;
    const from = pick(missing);
    const remembered = this.known.find((entry) => entry.step === number && matches(entry.target, from));
    if (!remembered) return undefined;
    const to = await session.callPage("findByMark", remembered.mark);
    if (!to || changesMeaning(from, to)) return undefined;
    const repaired = replaceTarget(step, { from, to });
    if (JSON.stringify(repaired) === JSON.stringify(step)) return undefined;
    this.repairs.push({ step: number, from, to });
    session.monitor.addNote(`${JSON.stringify(from)} is not on the page any more; used ${JSON.stringify(to)}, which has the same identity in the page code`);
    return repaired;
  }

  applyTo(steps: Step[]): Step[] {
    return this.repairs.reduce((current, repair) => current.map((step, index) => (index === repair.step ? replaceTarget(step, repair) : step)), steps);
  }

  collect(steps: Step[]): RememberedTarget[] {
    const entries = new Map(this.known.map((entry) => [this.keyOf(entry), entry]));
    for (const [key, entry] of this.seen) entries.set(key, entry);
    return [...entries.values()].filter(({ step, target }) => isUsed(steps[step], target) || isFillField(steps[step], target));
  }

  private remember(entry: RememberedTarget): void {
    this.seen.set(this.keyOf(entry), entry);
  }

  private keyOf({ step, target }: RememberedTarget): string {
    return JSON.stringify([step, ...[...KINDS, "near", "nth"].map((key) => target[key as keyof Target] ?? null)]);
  }
}
