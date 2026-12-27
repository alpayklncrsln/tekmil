import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { PageOptions } from "./page-api.js";

export function createSnapshot({ collapse, isHeading, isVisible }: Dom, { kindOf, labelText, nameOf, describe }: Controls, { viewMaxLength }: PageOptions) {
  const SKIPPED_TAGS = ["script", "style", "noscript", "template", "svg"];
  const MAX_ROW_TEXT = 40;
  const MIN_JOINED_LINKS = 6;
  const MIN_JOINED_NUMBERS = 4;
  const NUMBER_BUTTONS = /\[button: \d+[^\]]*\](?:(?: \|)? \[button: \d+[^\]]*\]){3,}/g;
  const OPAQUE_TAGS = ["iframe", "frame", "canvas"];

  function describeOpaque(element: Element): string {
    if (!["iframe", "frame"].includes(element.localName)) return `${element.localName}: content not readable`;
    const { name, title, id, src } = element as HTMLIFrameElement;
    return `iframe: ${title || name || id || src.split("?")[0] || "unnamed"}; enter it with a frame step`;
  }

  function childrenOf(element: Element): Iterable<Node> {
    if (element.shadowRoot) return element.shadowRoot.childNodes;
    const assigned = element.localName === "slot" ? (element as HTMLSlotElement).assignedNodes() : [];
    return assigned.length ? assigned : element.childNodes;
  }

  function repeatsControlName(element: Element): boolean {
    const control = element.localName === "label" ? (element as HTMLLabelElement).control : null;
    return control !== null && kindOf(control) !== null && isVisible(control) && nameOf(control).includes(labelText(element));
  }

  function standsInRow(element: Element): boolean {
    const parent = element.parentElement;
    if (!parent || element.childElementCount || isHeading(element) || (element.textContent ?? "").length > MAX_ROW_TEXT) return false;
    const { display, flexDirection } = getComputedStyle(parent);
    return display.endsWith("grid") || (display.endsWith("flex") && flexDirection.startsWith("row"));
  }

  function collectLines(): string[] {
    const lines: string[] = [];
    let buffer = "";

    function flush(): void {
      const line = collapse(buffer).replace(/^\|\s*/, "");
      if (line && line !== "#" && line !== lines.at(-1)) lines.push(line);
      buffer = "";
    }

    function visitContent(element: Element, display: string): void {
      if (display === "block" && standsInRow(element)) {
        buffer += `${/[^\s\]|]\s*$/.test(buffer) ? " | " : " "}${element.textContent} `;
        return;
      }
      const isCell = display === "table-cell";
      const isBlock = !isCell && display !== "contents" && !display.startsWith("inline");
      if (isBlock) flush();
      if (isCell) buffer += " | ";
      if (isHeading(element)) buffer += "# ";
      if (repeatsControlName(element)) {
        [...element.querySelectorAll("*")].filter((child) => kindOf(child) && isVisible(child)).forEach(visit);
      } else {
        for (const child of childrenOf(element)) visit(child);
      }
      if (isBlock) flush();
    }

    function visit(node: Node): void {
      if (node.nodeType === Node.TEXT_NODE) buffer += node.textContent;
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      const tag = element.localName;
      if (SKIPPED_TAGS.includes(tag)) return;
      const { display } = getComputedStyle(element);
      if (display !== "contents" && !isVisible(element)) return;
      if (kindOf(element)) buffer += ` ${describe(element, viewMaxLength)} `;
      else if (OPAQUE_TAGS.includes(tag)) buffer += ` [${describeOpaque(element)}] `;
      else if (tag === "br") flush();
      else if (tag === "img") buffer += element.getAttribute("alt") ? ` [image: ${element.getAttribute("alt")}] ` : "";
      else visitContent(element, display);
    }

    if (document.body) visit(document.body);
    flush();
    return lines;
  }

  function joinLinks(lines: string[]): string[] {
    const joined: string[] = [];
    let names: string[] = [];
    const flush = () => {
      joined.push(...(names.length >= MIN_JOINED_LINKS ? [`[links: ${names.join(" | ")}]`] : names.map((name) => `[link: ${name}]`)));
      names = [];
    };
    for (const line of lines) {
      const name = /^\[link: ([^[\]|]+)\]$/.exec(line)?.[1];
      if (name) names.push(name);
      else {
        flush();
        joined.push(line);
      }
    }
    flush();
    return joined;
  }

  function joinNumbers(line: string): string {
    return line.replace(NUMBER_BUTTONS, (run) => {
      const buttons = [...run.matchAll(/\[button: ((\d+)([^\]()]*?))( \([^)]*\))?\]/g)].map(([whole, name, number, unit, state = ""]) => ({ whole, name, number: Number(number), kind: unit + state, state }));
      const parts: string[] = [];
      for (let start = 0, end = 0; start < buttons.length; start = end) {
        for (end = start + 1; end < buttons.length && buttons[end].kind === buttons[start].kind && buttons[end].number === buttons[end - 1].number + 1;) end++;
        const [first, last] = [buttons[start], buttons[end - 1]];
        if (end - start < MIN_JOINED_NUMBERS) parts.push(...buttons.slice(start, end).map(({ whole }) => whole));
        else parts.push(`[buttons: ${first.name}–${last.name}${first.state}]`);
      }
      return parts.length < buttons.length ? parts.join(" ") : run;
    });
  }

  function snapshot(): string {
    const text = joinLinks(collectLines()).map(joinNumbers).join("\n");
    if (text.length <= viewMaxLength) return text;
    return `${text.slice(0, viewMaxLength)}\n… (truncated, ${text.length} characters in total)`;
  }

  return { snapshot };
}
