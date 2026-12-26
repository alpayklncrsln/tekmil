import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { PageOptions } from "./page-api.js";

export function createSnapshot({ collapse, isHeading, isVisible }: Dom, { kindOf, labelText, nameOf, describe }: Controls, { viewMaxLength }: PageOptions) {
  const SKIPPED_TAGS = ["script", "style", "noscript", "template", "svg"];
  const OPAQUE_TAGS = ["iframe", "canvas"];

  function childrenOf(element: Element): Iterable<Node> {
    if (element.shadowRoot) return element.shadowRoot.childNodes;
    const assigned = element.localName === "slot" ? (element as HTMLSlotElement).assignedNodes() : [];
    return assigned.length ? assigned : element.childNodes;
  }

  function repeatsControlName(element: Element): boolean {
    const control = element.localName === "label" ? (element as HTMLLabelElement).control : null;
    return control !== null && kindOf(control) !== null && isVisible(control) && nameOf(control).includes(labelText(element));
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
      else if (OPAQUE_TAGS.includes(tag)) buffer += ` [${tag}: content not readable] `;
      else if (tag === "br") flush();
      else if (tag === "img") buffer += element.getAttribute("alt") ? ` [image: ${element.getAttribute("alt")}] ` : "";
      else visitContent(element, display);
    }

    if (document.body) visit(document.body);
    flush();
    return lines;
  }

  function snapshot(): string {
    const text = collectLines().join("\n");
    if (text.length <= viewMaxLength) return text;
    return `${text.slice(0, viewMaxLength)}\n… (truncated, ${text.length} characters in total)`;
  }

  return { snapshot };
}
