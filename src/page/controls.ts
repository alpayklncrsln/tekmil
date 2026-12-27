import type { Dom } from "./dom.js";

export type ControlKind = "button" | "link" | "field" | "element";

export function createControls({ collapse, shorten, textOf }: Dom) {
  const BUTTON_INPUTS = ["submit", "button", "reset", "image"];
  const FIELD_ROLES = ["textbox", "searchbox", "combobox", "checkbox", "radio", "switch", "spinbutton"];
  const TOGGLE_ROLES = ["checkbox", "radio", "switch"];
  const ELEMENT_ROLES = ["tab", "menuitem", "option", "treeitem"];
  const NATIVE_CONTROLS = "a[href],button,input,select,textarea,summary,[role=button],[role=link]";
  const CHOICES = ELEMENT_ROLES.map((role) => `[role=${role}]`).join(",");
  const FIELDS = "input:not([type=hidden]),select,textarea";
  const NEARBY_LEVELS = 3;
  const UNNAMED = "unnamed";
  const NAME_LENGTH = 80;
  const LABEL_LENGTH = 40;
  const MIN_MARK_SIZE = 8;
  const PLAIN_VALUE = /^\p{L}[\p{L}\d -]{1,29}$/u;
  const OPTION_COUNT = 12;
  const CHOSEN_CLASS = /^(?:is-|[\w-]*--?)?(?:active|selected|checked|on|pressed|chosen|secili|aktif)$/i;

  function isClickableContainer(element: Element): boolean {
    const parent = element.parentElement;
    return element instanceof HTMLElement
      && parent !== null
      && getComputedStyle(element).cursor === "pointer"
      && getComputedStyle(parent).cursor !== "pointer"
      && !element.closest(`label,${NATIVE_CONTROLS}`)
      && !element.querySelector(`${NATIVE_CONTROLS},${CHOICES}`)
      && (collapse(textOf(element)) !== "" || markName(element) !== "");
  }

  function markName(element: Element): string {
    const { width, height } = element.getBoundingClientRect();
    if (width < MIN_MARK_SIZE || height < MIN_MARK_SIZE || element.childElementCount > 1) return "";
    const picture = element.querySelector("img[alt]")?.getAttribute("alt") ?? element.querySelector("svg title")?.textContent;
    const value = Object.values((element as HTMLElement).dataset).find((text) => PLAIN_VALUE.test(text ?? ""));
    return collapse(element.getAttribute("aria-label")) || collapse(element.getAttribute("title")) || collapse(picture) || collapse(value);
  }

  const isDraggable = (element: Element) => element.getAttribute("draggable") === "true"
    && !element.querySelector(`${NATIVE_CONTROLS},${CHOICES}`) && collapse(textOf(element)) !== "";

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
    if (isClickableContainer(element)) return "button";
    return isDraggable(element) ? "element" : null;
  }

  let labelledIds: Map<Node, Set<string>> | undefined;

  function idsWithLabel(root: Node): Set<string> {
    if (!labelledIds) queueMicrotask(() => { labelledIds = undefined; });
    labelledIds ??= new Map();
    const known = labelledIds.get(root);
    if (known) return known;
    const ids = new Set([...(root as Document).querySelectorAll<HTMLLabelElement>("label[for]")].map(({ htmlFor }) => htmlFor));
    labelledIds.set(root, ids);
    return ids;
  }

  function labelsOf(element: Element): HTMLLabelElement[] {
    const mayHaveLabel = element.closest("label") !== null || (element.id !== "" && idsWithLabel(element.getRootNode()).has(element.id));
    return mayHaveLabel ? [...((element as HTMLInputElement).labels ?? [])] : [];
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
    return kind === "field" && !TOGGLE_ROLES.includes(element.getAttribute("role") ?? "") ? "" : contentName(element);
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

  function precedingText(element: Element): string {
    if (kindOf(element) !== "field") return "";
    const before = element.previousElementSibling ?? element.parentElement?.previousElementSibling;
    if (!before || before.matches(`${FIELDS},h1,h2,h3,h4,h5,h6`) || before.querySelector(`${FIELDS},${NATIVE_CONTROLS}`)) return "";
    const [label, ...rest] = collapse(textOf(before)).split(":");
    if (rest.length) return label.length <= NAME_LENGTH ? label : "";
    const steady = collapse([...before.childNodes].filter(({ nodeType }) => nodeType === Node.TEXT_NODE).map(({ textContent }) => textContent).join(" ")) || label;
    const isAlone = element.previousElementSibling === before && element.parentElement!.querySelectorAll(FIELDS).length === 1;
    return isAlone && steady.length <= LABEL_LENGTH ? steady : "";
  }

  function textBeside(element: Element): string {
    if (!["checkbox", "radio"].includes((element as HTMLInputElement).type)) return "";
    const next = element.nextSibling;
    return next?.nodeType === Node.TEXT_NODE ? collapse(next.textContent) : "";
  }

  function hasAccessibleName(element: Element): boolean {
    const labels = labelsOf(element);
    return [referencedName(element), element.getAttribute("aria-label"), ...labels.map(labelText), ownName(element), element.getAttribute("title")]
      .some((name) => collapse(name) !== "");
  }

  function nameOf(element: Element): string {
    const attribute = (name: string) => collapse(element.getAttribute(name));
    const labels = labelsOf(element);
    return referencedName(element) || attribute("aria-label") || collapse(labels.map(labelText).join(" "))
      || ownName(element) || nearbyLabel(element) || textBeside(element) || attribute("alt") || attribute("placeholder") || attribute("title") || attribute("name") || precedingText(element) || (kindOf(element) === "button" ? markName(element) : "");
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
    if (input.type === "range") return ` = "${value}"; slider from ${input.min || 0} to ${input.max || 100}, step ${input.step || 1}`;
    return value ? ` = "${shorten(value, NAME_LENGTH)}"` : "";
  }

  function describeChoice(element: Element): string {
    if (element.getAttribute("aria-pressed") === "true") return " (pressed)";
    const isChosen = element.getAttribute("aria-selected") === "true" || [...element.classList].some((name) => CHOSEN_CLASS.test(name));
    return isChosen ? " (selected)" : "";
  }

  const offersSuggestions = (field: Element) => field.localName !== "select"
    && (field.getAttribute("role") === "combobox" || field.hasAttribute("list") || ["list", "both"].includes(field.getAttribute("aria-autocomplete") ?? ""));

  function describe(element: Element, nameLength = NAME_LENGTH): string {
    const kind = kindOf(element);
    const name = shorten(nameOf(element) || UNNAMED, nameLength);
    return `[${kind}: ${name}${kind === "field" ? describeState(element) + (offersSuggestions(element) ? " (suggestions)" : "") : kind === "link" ? "" : describeChoice(element)}${isDisabled(element) ? " (disabled)" : ""}]`;
  }

  return { UNNAMED, kindOf, labelText, nameOf, hasAccessibleName, isDisabled, describe };
}

export type Controls = ReturnType<typeof createControls>;
