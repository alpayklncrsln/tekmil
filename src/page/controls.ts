import type { Dom } from "./dom.js";

export type ControlKind = "button" | "link" | "field" | "element";

export function createControls({ collapse, shorten, textOf }: Dom) {
  const BUTTON_INPUTS = ["submit", "button", "reset", "image"];
  const FIELD_ROLES = ["textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "spinbutton"];
  const ELEMENT_ROLES = ["tab", "menuitem", "option", "treeitem"];
  const NATIVE_CONTROLS = "a[href],button,input,select,textarea,summary,[role=button],[role=link]";
  const FIELDS = "input:not([type=hidden]),select,textarea";
  const NEARBY_LEVELS = 3;
  const NAME_LENGTH = 80;
  const OPTION_COUNT = 12;

  function isClickableContainer(element: Element): boolean {
    const parent = element.parentElement;
    return element instanceof HTMLElement
      && parent !== null
      && getComputedStyle(element).cursor === "pointer"
      && getComputedStyle(parent).cursor !== "pointer"
      && !element.closest(`label,${NATIVE_CONTROLS}`)
      && !element.querySelector(NATIVE_CONTROLS)
      && collapse(textOf(element)) !== "";
  }

  function kindOf(element: Element): ControlKind | null {
    const tag = element.localName;
    const role = element.getAttribute("role") ?? "";
    if (tag === "input") {
      const { type } = element as HTMLInputElement;
      if (type === "hidden") return null;
      return BUTTON_INPUTS.includes(type) ? "button" : "field";
    }
    if (tag === "textarea" || tag === "select" || FIELD_ROLES.includes(role)) return "field";
    if (ELEMENT_ROLES.includes(role)) return "element";
    if (role === "button" || tag === "button" || tag === "summary") return "button";
    if (role === "link" || (tag === "a" && element.hasAttribute("href"))) return "link";
    const { isContentEditable, parentElement } = element as HTMLElement;
    if (isContentEditable) return parentElement?.isContentEditable ? null : "field";
    return isClickableContainer(element) ? "button" : null;
  }

  function labelText(label: Element): string {
    const copy = label.cloneNode(true) as Element;
    copy.querySelectorAll("input,select,textarea,script,style").forEach((child) => child.remove());
    return collapse(copy.textContent);
  }

  function referencedName(element: Element): string {
    const root = element.getRootNode() as Document | ShadowRoot;
    const ids = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
    return collapse(ids.map((id) => root.getElementById(id)?.textContent ?? "").join(" "));
  }

  function contentName(element: Element): string {
    const image = element.querySelector("img[alt]")?.getAttribute("alt") ?? element.querySelector("svg title")?.textContent;
    return collapse(textOf(element)) || collapse(image);
  }

  function ownName(element: Element): string {
    const kind = kindOf(element);
    const input = element as HTMLInputElement;
    if (element.localName === "input" && kind === "button") return collapse(input.value || input.alt || input.title) || input.type;
    return kind === "field" ? "" : contentName(element);
  }

  function nearbyLabel(element: Element): string {
    if (kindOf(element) !== "field") return "";
    let container = element.parentElement;
    for (let level = 0; container && level < NEARBY_LEVELS; level++, container = container.parentElement) {
      if (container.querySelectorAll(FIELDS).length > 1) return "";
      const label = [...container.querySelectorAll("label")].find(({ control }) => control === null);
      if (label) return labelText(label);
    }
    return "";
  }

  function nameOf(element: Element): string {
    const attribute = (name: string) => collapse(element.getAttribute(name));
    const labels = [...((element as HTMLInputElement).labels ?? [])];
    return referencedName(element) || attribute("aria-label") || collapse(labels.map(labelText).join(" "))
      || ownName(element) || nearbyLabel(element) || attribute("placeholder") || attribute("title") || attribute("name");
  }

  const isDisabled = (element: Element) => element.matches(":disabled") || element.getAttribute("aria-disabled") === "true";

  function describeSelect(select: HTMLSelectElement): string {
    const labels = [...select.options].map((option) => collapse(option.label));
    const rest = labels.length > OPTION_COUNT ? `, … (${labels.length})` : "";
    const selected = [...select.selectedOptions].map((option) => collapse(option.label)).join(", ");
    return ` = "${selected}"; options: ${labels.slice(0, OPTION_COUNT).join(", ")}${rest}`;
  }

  function describeState(field: Element): string {
    const input = field as HTMLInputElement;
    if (field.localName === "select") return describeSelect(field as HTMLSelectElement);
    if (input.type === "checkbox" || input.type === "radio") return input.checked ? " (checked)" : " (unchecked)";
    if (field.hasAttribute("aria-checked")) return field.getAttribute("aria-checked") === "true" ? " (checked)" : " (unchecked)";
    if (input.type === "password") return input.value ? " = (hidden)" : "";
    const value = collapse(input.value ?? field.textContent);
    return value ? ` = "${shorten(value, NAME_LENGTH)}"` : "";
  }

  function describe(element: Element, nameLength = NAME_LENGTH): string {
    const kind = kindOf(element);
    const name = shorten(nameOf(element) || "unnamed", nameLength);
    return `[${kind}: ${name}${kind === "field" ? describeState(element) : ""}${isDisabled(element) ? " (disabled)" : ""}]`;
  }

  return { kindOf, labelText, nameOf, isDisabled, describe };
}

export type Controls = ReturnType<typeof createControls>;
