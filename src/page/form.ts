import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { Locator } from "./locator.js";
import type { Lookup, Target } from "./page-api.js";

export function createForm({ collapse, normalize }: Dom, { locate, rejection }: Locator, { nameOf }: Controls) {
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

  function asDateValue(text: string): string {
    const parts = /^\s*(\d{1,2})([./-])(\d{1,2})\2(\d{4})\s*$/.exec(text);
    if (!parts) return text;
    const [, first, separator, second, year] = parts;
    const isDayFirst = separator === "." || Number(first) > 12;
    if (!isDayFirst && Number(second) <= 12) return text;
    const [day, month] = isDayFirst ? [first, second] : [second, first];
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  const isAssigned = (element: Element) => element.localName === "input" && ASSIGNED_INPUTS.includes((element as HTMLInputElement).type);

  function prepareType(target: Target, text: string): Lookup {
    const element = locate(target);
    if (!(element instanceof Element)) return element;
    if (!acceptsText(element)) return rejection("unsupported", [element]);
    const input = element as HTMLInputElement;
    if (input.readOnly) return rejection("read-only", [element]);
    input.scrollIntoView({ block: "center", behavior: "instant" });
    input.focus();
    if (isAssigned(input)) {
      assignValue(input, input.type === "date" ? asDateValue(text) : text);
      return { status: "found", assigned: true, isSecret: input.type === "password" };
    }
    if (typeof input.select === "function") input.select();
    else getSelection()?.selectAllChildren(element);
    return { status: "found", isSecret: input.type === "password" };
  }

  function emptyRequiredFields(submitter: Target): string[] {
    const element = locate(submitter);
    if (!(element instanceof Element)) return [];
    const button = element.closest("button,input") as HTMLButtonElement | null;
    const form = button?.form;
    if (!form || button.type !== "submit" || form.noValidate || button.formNoValidate) return [];
    const empty = [...form.elements].filter((field) => (field as HTMLInputElement).validity?.valueMissing && (field as HTMLInputElement).willValidate);
    return [...new Set(empty.map((field) => nameOf(field) || field.localName))];
  }

  function fieldContent(target: Target): string | null {
    const element = locate(target);
    if (!(element instanceof Element)) return null;
    const input = element as HTMLInputElement;
    if (input.type === "checkbox" || input.type === "radio") return input.checked ? "checked" : "unchecked";
    if (element.hasAttribute("aria-checked")) return element.getAttribute("aria-checked") === "true" ? "checked" : "unchecked";
    if (element.localName === "select") return collapse((element as HTMLSelectElement).selectedOptions[0]?.label);
    return input.value ?? collapse(element.textContent);
  }

  function fieldFilling(target: Target): "browser" | "typed" | "empty" {
    const element = locate(target);
    if (!(element instanceof Element)) return "empty";
    if (element.matches(":autofill")) return "browser";
    return (element as HTMLInputElement).value ? "typed" : "empty";
  }

  function prepareUpload(target: Target): Lookup {
    const element = locate(target);
    if (!(element instanceof Element)) return element;
    if ((element as HTMLInputElement).type !== "file") return rejection("unsupported", [element]);
    (element as HTMLInputElement).focus();
    return { status: "found" };
  }

  function typedValueMismatch(text: string): string | null {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const input = active as HTMLInputElement | null;
    if (typeof input?.value !== "string" || input.type === "password") return null;
    const unifyBreaks = (value: string) => value.replace(/\r\n/g, "\n");
    const wanted = input.type === "date" ? asDateValue(text) : text;
    return unifyBreaks(input.value) === unifyBreaks(wanted) ? null : input.value;
  }

  const isCustomList = (element: Element) =>
    ["combobox", "listbox"].includes(element.getAttribute("role") ?? "") || element.hasAttribute("aria-haspopup") || element.hasAttribute("list");

  function fieldKind(target: Target): Lookup {
    const element = locate(target);
    if (!(element instanceof Element)) return element;
    const isBox = ["checkbox", "radio"].includes((element as HTMLInputElement).type) || element.hasAttribute("aria-checked");
    const kind = isBox ? "box" : element.localName === "select" || (isCustomList(element) && !acceptsText(element)) ? "choice" : "text";
    return { status: "found", kind };
  }

  function selectOption(target: Target, option: string | string[]): Lookup {
    const element = locate(target);
    if (!(element instanceof Element)) return element;
    if (element.localName !== "select") return isCustomList(element) || (element as HTMLInputElement).readOnly ? { status: "found", isCustom: true } : rejection("unsupported", [element]);
    const select = element as HTMLSelectElement;
    const options = [...select.options];
    const wanted = [option].flat().map(normalize);
    if (wanted.length > 1 && !select.multiple) return rejection("unsupported", [element]);
    const matches = options.filter(({ label }) => wanted.includes(normalize(label)));
    if (matches.length !== new Set(wanted).size || matches.some(({ disabled }) => disabled)) {
      return { status: "option-missing", candidates: options.slice(0, MAX_OPTIONS).map(({ label }) => collapse(label)) };
    }
    select.focus();
    if (Array.isArray(option)) options.forEach((candidate) => { candidate.selected = matches.includes(candidate); });
    else matches[0].selected = true;
    notifyChange(select);
    return { status: "found" };
  }

  return { prepareType, prepareUpload, emptyRequiredFields, fieldContent, fieldFilling, typedValueMismatch, selectOption, fieldKind, acceptsText, isAssigned };
}

export type Form = ReturnType<typeof createForm>;
