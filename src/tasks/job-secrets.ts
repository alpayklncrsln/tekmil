import { hideSecretValues, isSecretName } from "../shared/mask.js";
import { findPlaceholders, PLACEHOLDER_NAME } from "../shared/placeholders.js";
import { stepListSchema, type Step } from "./steps.js";

type Fields = Record<string, unknown>;

const SHORTEST_PART = 6;
const DEFAULT_NAME = "secret";
const REPEATED = "a password is inside a `repeat`. Put the values into a .csv file, name it with `from` and save again";
const UNSAFE = "the password also stands where a step needs a fixed word, so it could not be taken out";

const isObject = (part: unknown): part is Fields => typeof part === "object" && part !== null && !Array.isArray(part);
const isLiteral = (part: unknown): part is string => typeof part === "string" && part !== "" && !findPlaceholders(part).length;

export class JobSecrets {
  readonly names: string[] = [];
  private nameByValue = new Map<string, string>();

  constructor(private typedSecrets: Iterable<string>) {}

  hide(steps: Step[]): Step[] {
    const hidden = this.replaceKnown(this.hideNamed(steps, "")) as Step[];
    const isRepeated = hidden.some((step, index) => "repeat" in step && JSON.stringify(step) !== JSON.stringify(steps[index]));
    if (isRepeated) throw new Error(REPEATED);
    if (!stepListSchema.safeParse(hidden).success) throw new Error(UNSAFE);
    return hidden;
  }

  private hideNamed(part: unknown, key: string): unknown {
    if (Array.isArray(part)) return part.map((item) => this.hideNamed(item, key));
    if (typeof part === "string" && ["goto", "url", "body"].includes(key)) return hideSecretValues(part, (name, value) => this.placeholderFor(name, value));
    if (!isObject(part)) return part;
    return Object.fromEntries(Object.entries(part).map(([name, value]) => [name, this.hideField(part, name, value, key)]));
  }

  private hideField(owner: Fields, name: string, value: unknown, key: string): unknown {
    const label = key === "type" && name === "text" ? String(owner.field) : name;
    const holdsValues = (key === "type" && name === "text") || ["fill", "headers", "values"].includes(key);
    return holdsValues && isLiteral(value) && isSecretName(label) ? this.placeholderFor(label, value) : this.hideNamed(value, name);
  }

  private replaceKnown(part: unknown): unknown {
    if (Array.isArray(part)) return part.map((item) => this.replaceKnown(item));
    if (isObject(part)) return Object.fromEntries(Object.entries(part).map(([name, value]) => [name, this.replaceKnownIn(part, name, value)]));
    return isLiteral(part) ? this.replaceValues(part, DEFAULT_NAME) : part;
  }

  private replaceKnownIn(owner: Fields, name: string, value: unknown): unknown {
    if (!isLiteral(value)) return this.replaceKnown(value);
    return this.replaceValues(value, name === "text" && typeof owner.field === "string" ? owner.field : name);
  }

  private replaceValues(text: string, label: string): string {
    const values = [...new Set([...this.nameByValue.keys(), ...this.typedSecrets])].sort((one, other) => other.length - one.length);
    if (values.includes(text)) return this.placeholderFor(label, text);
    const found = values.find((value) => value.length >= SHORTEST_PART && text.includes(value));
    return found === undefined ? text : text.replaceAll(found, () => this.placeholderFor(DEFAULT_NAME, found));
  }

  private placeholderFor(label: string, value: string): string {
    let name = this.nameByValue.get(value);
    if (name === undefined) {
      const base = PLACEHOLDER_NAME.test(label) ? label : label.replace(/[^\p{L}\p{N}_ .-]/gu, "").trim() || DEFAULT_NAME;
      name = base;
      for (let copy = 2; this.names.includes(name); copy++) name = `${base} ${copy}`;
      this.names.push(name);
      this.nameByValue.set(value, name);
    }
    return `{{${name}}}`;
  }
}
