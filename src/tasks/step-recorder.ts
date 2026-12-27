import { parseKeyStroke } from "../browser/keyboard.js";
import type { FieldTarget, RecordedEvent, RecordedStep } from "../page/action-recorder.js";
import { maskSecrets, removeSecretParameters } from "../shared/mask.js";

type Typing = Extract<RecordedStep, { type: unknown }>["type"];

const isSameField = (first: { field?: string; nth?: number }, second: FieldTarget) => first.field === second.field && first.nth === second.nth;
const isTab = (step: RecordedStep) => "press" in step && /(?:^|\+)Tab$/.test(step.press);
const isEnter = (step?: RecordedStep) => step !== undefined && "press" in step && /(?:^|\+)Enter$/.test(step.press);
const isSecret = ({ text, clear }: Typing) => text === undefined && !clear;

export class StepRecorder {
  readonly steps: RecordedStep[] = [];
  private skipped = new Set<string>();
  private pageStart = 0;

  constructor(url: string) {
    this.open(url);
  }

  get notRecorded(): string[] {
    return [...this.skipped];
  }

  get secretFields(): string[] {
    return [...new Set(this.steps.flatMap((step) => ("type" in step && isSecret(step.type) ? [step.type.field] : [])))];
  }

  startPage(): void {
    this.pageStart = this.steps.length;
  }

  add(event: RecordedEvent): void {
    if ("skipped" in event) {
      this.skipped.add(event.skipped);
      return;
    }
    const { step, isLineBreak } = event;
    if ("goto" in step) this.open(step.goto);
    else if ("type" in step) this.type(step.type, isLineBreak);
    else if ("select" in step) this.select(step);
    else if (!("press" in step) || parseKeyStroke(step.press)) this.steps.push(step);
  }

  private open(address: string): void {
    if (!/^https?:/i.test(address)) {
      this.skipped.add("going back to a page without an address");
      return;
    }
    const url = removeSecretParameters(address);
    if (url !== new URL(address).href) this.skipped.add(`secret parts of the address ${url}`);
    this.steps.push({ goto: url });
  }

  private select(step: Extract<RecordedStep, { select: unknown }>): void {
    const last = this.steps.at(-1);
    const isSelectedAgain = this.steps.length > this.pageStart && last && "select" in last && isSameField(last.select, step.select);
    if (isSelectedAgain) this.steps.pop();
    this.steps.push(step);
  }

  private type(typing: Typing, isLineBreak = false): void {
    if (isLineBreak && isEnter(this.steps.at(-1))) this.steps.pop();
    const last = this.steps.at(-1);
    if (last && "click" in last && isSameField(last.click, typing)) this.steps.pop();
    const known = this.findTyping(typing);
    const previous = this.steps[known] as { type: Typing } | undefined;
    const { field, nth, text } = typing;
    const mustHide = (previous && isSecret(previous.type)) || (text !== undefined && maskSecrets(text) !== text);
    const step = { type: mustHide ? { field, nth } : typing };
    if (previous) this.steps[known] = step;
    else this.steps.push(step);
  }

  private findTyping(target: FieldTarget): number {
    for (let index = this.steps.length - 1; index >= this.pageStart; index--) {
      const step = this.steps[index];
      if ("type" in step && isSameField(step.type, target)) return index;
      if (!("type" in step) && !isTab(step)) return -1;
    }
    return -1;
  }
}
