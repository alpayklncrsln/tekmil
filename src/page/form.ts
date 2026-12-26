import type { Dom } from "./dom.js";
import type { Locator } from "./locator.js";
import type { Lookup, Target } from "./page-api.js";

export function createForm({ collapse, normalize }: Dom, { locate, rejection }: Locator) {
  const UNTYPABLE_INPUTS = ["checkbox", "radio", "file"];
  const ASSIGNED_INPUTS = ["date", "time", "month", "week", "datetime-local", "color", "range"];
  const MAX_OPTIONS = 20;

  function notifyChange(field: Element): void {
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function assignValue(input: HTMLInputElement, value: string): void {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    notifyChange(input);
  }

  function acceptsText(element: Element): boolean {
    if (element.localName === "input") return !UNTYPABLE_INPUTS.includes((element as HTMLInputElement).type);
    return element.localName === "textarea" || (element as HTMLElement).isContentEditable;
  }

  function prepareType(target: Target, text: string): Lookup {
    const element = locate(target);
    if (!(element instanceof Element)) return element;
    if (!acceptsText(element)) return rejection("unsupported", [element]);
    const input = element as HTMLInputElement;
    if (input.readOnly) return rejection("disabled", [element]);
    input.scrollIntoView({ block: "center", behavior: "instant" });
    input.focus();
    if (ASSIGNED_INPUTS.includes(input.type)) {
      assignValue(input, text);
      return { status: "found", assigned: true };
    }
    if (typeof input.select === "function") input.select();
    else getSelection()?.selectAllChildren(element);
    return { status: "found" };
  }

  function typedValueMismatch(text: string): string | null {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const input = active as HTMLInputElement | null;
    if (typeof input?.value !== "string" || input.type === "password") return null;
    const unifyBreaks = (value: string) => value.replace(/\r\n/g, "\n");
    return unifyBreaks(input.value) === unifyBreaks(text) ? null : input.value;
  }

  function selectOption(target: Target, option: string): Lookup {
    const element = locate(target);
    if (!(element instanceof Element)) return element;
    if (element.localName !== "select") return rejection("unsupported", [element]);
    const select = element as HTMLSelectElement;
    const options = [...select.options];
    const matches = options.filter(({ label }) => normalize(label) === normalize(option));
    if (matches.length !== 1 || matches[0].disabled) {
      return { status: "option-missing", candidates: options.slice(0, MAX_OPTIONS).map(({ label }) => collapse(label)) };
    }
    select.focus();
    matches[0].selected = true;
    notifyChange(select);
    return { status: "found" };
  }

  return { prepareType, typedValueMismatch, selectOption };
}
