import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { Form } from "./form.js";
import type { Locator } from "./locator.js";
import type { Target } from "./page-api.js";

export type FieldTarget = { field: string; nth?: number };

export type RecordedStep =
  | { goto: string }
  | { click: Target }
  | { type: FieldTarget & { text?: string; clear?: true } }
  | { select: FieldTarget & { option: string } }
  | { press: string };

export type RecordedEvent = { step: RecordedStep; isLineBreak?: boolean } | { skipped: string };

export type RecorderOptions = { binding: string; secretField: string };

export function installActionRecorder(
  { collapse, normalize, shorten, textOf, allElements }: Dom,
  { kindOf, nameOf, isDisabled }: Controls,
  { targetOf }: Locator,
  { acceptsText, emptyRequiredFields, isAssigned }: Form,
  { binding, secretField }: RecorderOptions,
): void {
  if (self !== top) return;
  const CLICK_TOLERANCE = 5;
  const TEXT_LENGTH = 60;
  const CARET_KEYS = ["Backspace", "Delete", "Home", "End", "ArrowLeft", "ArrowRight"];
  const VERTICAL_KEYS = ["ArrowUp", "ArrowDown"];
  const MULTILINE_KEYS = [...VERTICAL_KEYS, "PageUp", "PageDown"];
  const EDITING_SHORTCUTS = ["a", "c", "v", "x", "y", "z"];
  const LINE_BREAKS = ["insertLineBreak", "insertParagraph"];
  const SECRET_PURPOSES = ["current-password", "new-password", "one-time-code", "cc-number", "cc-csc", "cc-exp", "cc-exp-month", "cc-exp-year"];
  const SECRET_FIELD = new RegExp(secretField);

  const scope = globalThis as any;
  const listeners = new AbortController();
  scope.tekmilRecorder?.abort();
  scope.tekmilRecorder = listeners;

  const passwords = new WeakSet<Element>();
  let pressed: { x: number; y: number; event?: RecordedEvent } | undefined;
  let keyOrigin: Element | null = null;
  let typing: { control: Element; target: FieldTarget | null } | undefined;

  const report = (event: RecordedEvent) => scope[binding](JSON.stringify(event));
  const elementsOf = (event: Event) => event.composedPath().filter((node) => node instanceof Element);
  const isInput = (element: Element, ...types: string[]) => element.localName === "input" && types.includes((element as HTMLInputElement).type);

  function controlOf(event: Event): Element | null {
    for (const element of elementsOf(event)) {
      if (kindOf(element)) return element;
      if (element.localName === "label" && (element as HTMLLabelElement).control) return (element as HTMLLabelElement).control;
    }
    return null;
  }

  function describe(element: Element): string {
    const id = element.id && ` id="${element.id}"`;
    const text = shorten(nameOf(element) || (kindOf(element) === "field" ? "" : collapse(textOf(element))), TEXT_LENGTH);
    return `<${element.localName}${id}>${text && ` "${text}"`}`;
  }

  function rememberPasswords(): void {
    allElements().filter((element) => isInput(element, "password")).forEach((element) => passwords.add(element));
  }

  function isSecret(field: Element): boolean {
    const purposes = (field.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/);
    return passwords.has(field) || isInput(field, "password") || purposes.some((purpose) => SECRET_PURPOSES.includes(purpose))
      || [nameOf(field), field.id, field.getAttribute("name") ?? ""].some((name) => SECRET_FIELD.test(normalize(name)));
  }

  function describeClick(event: Event): RecordedEvent | undefined {
    const control = controlOf(event);
    const [element] = elementsOf(event);
    if (!control) return !element || element === document.documentElement || element === document.body ? undefined : { skipped: `click on ${describe(element)}, which is not a known control` };
    if (isDisabled(control) || control.localName === "select" || isAssigned(control)) return undefined;
    if (isInput(control, "file")) return { skipped: `file for ${describe(control)}; add an \`upload\` step` };
    return clickOn(control);
  }

  function clickOn(control: Element): RecordedEvent {
    const target = targetOf(control);
    if (!target) return { skipped: `click on ${describe(control)}, which has no usable name` };
    const empty = emptyRequiredFields(target);
    return empty.length ? { skipped: `click on ${describe(control)} while required fields were empty: ${empty.join(", ")}` } : { step: { click: target } };
  }

  function describeKey({ key, ctrlKey, altKey, shiftKey, metaKey }: KeyboardEvent, isCommand: boolean): string {
    const name = key === " " ? "Space" : key;
    const held = [isCommand && ctrlKey && "Control", isCommand && altKey && "Alt", shiftKey && (isCommand || name.length > 1) && "Shift", metaKey && "Meta"];
    return [...held.filter(Boolean), name].join("+");
  }

  function editsText(field: Element, key: string, isCommand: boolean): boolean {
    if (CARET_KEYS.includes(key)) return true;
    if (isCommand) return EDITING_SHORTCUTS.includes(key.toLowerCase());
    if (key.length === 1) return true;
    if (field.localName !== "input") return MULTILINE_KEYS.includes(key);
    return VERTICAL_KEYS.includes(key) && (isAssigned(field) || isInput(field, "number"));
  }

  function isCoveredByOtherEvent(control: Element, key: string, isCommand: boolean): boolean {
    if (control.localName === "select") return !isCommand && key !== "Tab" && key !== "Escape";
    if (isInput(control, "checkbox", "radio")) return key === " " || (isInput(control, "radio") && key.startsWith("Arrow"));
    if (control.matches("a[href]")) return key === "Enter";
    if (control.matches("button,summary,input") && kindOf(control) === "button") return key === "Enter" || key === " ";
    return acceptsText(control) && editsText(control, key, isCommand);
  }

  function describeSelection(select: HTMLSelectElement, target: FieldTarget): RecordedEvent {
    const [selected, ...others] = select.selectedOptions;
    const option = collapse(selected?.label);
    const isUnique = [...select.options].filter(({ label }) => normalize(label) === normalize(option)).length === 1;
    return option && isUnique && !others.length ? { step: { select: { ...target, option } } } : { skipped: `selection in ${describe(select)}, which is not one uniquely named option` };
  }

  function describeTyping(field: Element, target: FieldTarget): RecordedStep {
    if (isSecret(field)) return { type: target };
    const text = (field as HTMLInputElement).value ?? textOf(field);
    return { type: text ? { ...target, text } : { ...target, clear: true } };
  }

  function listen<K extends keyof WindowEventMap>(name: K, handle: (event: WindowEventMap[K]) => void): void {
    addEventListener(name, (event) => { if (event.isTrusted) handle(event); }, { capture: true, signal: listeners.signal });
  }

  function noteFrame(): void {
    const frame = document.activeElement;
    if (frame?.localName !== "iframe") return;
    const name = ["title", "name", "id", "src"].map((attribute) => frame.getAttribute(attribute)).find(Boolean) ?? "unnamed";
    report({ skipped: `anything done inside the iframe "${shorten(name, TEXT_LENGTH)}"; add \`frame\` steps for it` });
  }

  listen("pointerdown", (event) => {
    rememberPasswords();
    typing = undefined;
    keyOrigin = null;
    pressed = event.button === 0 ? { x: event.clientX, y: event.clientY, event: describeClick(event) } : undefined;
  });

  listen("pointerup", ({ clientX, clientY }) => {
    if (pressed?.event && Math.hypot(clientX - pressed.x, clientY - pressed.y) <= CLICK_TOLERANCE) report(pressed.event);
    pressed = undefined;
  });

  listen("click", (event) => {
    const control = controlOf(event);
    if (event.detail === 0 && control && keyOrigin && (control === keyOrigin || isInput(control, "radio"))) report(clickOn(control));
  });

  listen("keydown", (event) => {
    if (event.isComposing) return;
    const control = controlOf(event);
    keyOrigin = control;
    const isCommand = (event.ctrlKey || event.altKey || event.metaKey) && !event.getModifierState("AltGraph");
    if (control && isCoveredByOtherEvent(control, event.key, isCommand)) return;
    report({ step: { press: describeKey(event, isCommand) } });
  });

  listen("input", (event) => {
    const control = controlOf(event);
    if (!control) return report({ skipped: `typing into ${describe(elementsOf(event)[0])}` });
    if (isInput(control, "checkbox", "radio", "file")) return;
    if (typing?.control !== control) typing = { control, target: targetOf(control) as FieldTarget | null };
    const { target } = typing;
    if (!target) return report({ skipped: `typing into ${describe(control)}, which has no usable name` });
    if (control.localName === "select" && !isSecret(control)) return report(describeSelection(control as HTMLSelectElement, target));
    report({ step: describeTyping(control, target), isLineBreak: LINE_BREAKS.includes((event as InputEvent).inputType) });
  });

  listen("dragstart", (event) => report({ skipped: `drag of ${describe(elementsOf(event)[0] ?? document.body)}; add a \`drag\` step` }));

  listen("blur", ({ target }) => {
    if (target !== window) return;
    if (document.activeElement?.localName === "iframe") noteFrame();
    else setTimeout(noteFrame);
  });
  noteFrame();
}
