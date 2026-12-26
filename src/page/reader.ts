import type { Dom } from "./dom.js";
import type { ReadRequest } from "./page-api.js";

export function createReader({ collapse, normalize, shorten, textOf, isHeading, isVisible, allElements }: Dom) {
  const ITEM_LENGTH = 500;
  const SECTION_LENGTH = 3000;
  const MAX_SELECTED = 50;
  const MAX_ROWS = 20;

  const itemText = (element: Element) => shorten(collapse(textOf(element)), ITEM_LENGTH);
  const unwrap = (items: string[], limit: number) => (items.length > 1 ? items.slice(0, limit) : items[0] || null);

  function hasText(text: string): boolean {
    const shadowTexts = allElements().flatMap(({ shadowRoot }) => [...(shadowRoot?.children ?? [])]).map(textOf);
    const bodyText = document.body ? textOf(document.body) : "";
    return normalize([bodyText, ...shadowTexts].join(" ")).includes(normalize(text));
  }

  function readSelector(selector: string): string | string[] | null {
    return unwrap([...document.querySelectorAll(selector)].filter(isVisible).map(itemText), MAX_SELECTED);
  }

  function textAfter(start: Element, heading: Element): string {
    const startsNextSection = (element: Element) => [element, ...element.querySelectorAll("h1,h2,h3,h4,h5,h6")]
      .some((candidate) => isHeading(candidate) && candidate.localName <= heading.localName);
    const parts: string[] = [];
    for (let next = start.nextElementSibling; next && !startsNextSection(next); next = next.nextElementSibling) {
      if (isVisible(next)) parts.push(textOf(next).trim());
    }
    return parts.filter(Boolean).join("\n");
  }

  function readSection(title: string): string | null {
    const heading = allElements().find((element) => isHeading(element) && isVisible(element) && normalize(textOf(element)) === normalize(title));
    if (!heading) return null;
    for (let start: Element | null = heading; start && start !== document.body; start = start.parentElement) {
      const text = textAfter(start, heading);
      if (text) return shorten(text, SECTION_LENGTH);
      if (start.matches("section,article,main")) return null;
    }
    return null;
  }

  function readRows(text: string): string | string[] | null {
    const wanted = normalize(text);
    const isMatch = (element: Element) =>
      !["script", "style"].includes(element.localName) && isVisible(element) && normalize(textOf(element)).includes(wanted);
    const innermost = (element: Element): Element[] => {
      const inner = [...element.children, ...(element.shadowRoot?.children ?? [])].flatMap(matchesWithin);
      return inner.length ? inner : [element];
    };
    const matchesWithin = (element: Element): Element[] => {
      if (isMatch(element)) return innermost(element);
      return element.shadowRoot ? [...element.shadowRoot.children].flatMap(matchesWithin) : [];
    };
    const roots = document.body ? [document.body, ...allElements().filter(({ shadowRoot }) => shadowRoot)] : [];
    const rows = roots.flatMap(matchesWithin).map((element) => itemText(element.closest("tr,li,p,dl") ?? element));
    return unwrap([...new Set(rows)], MAX_ROWS);
  }

  function read({ text, section, selector }: ReadRequest): string | string[] | null {
    if (selector !== undefined) return readSelector(selector);
    if (section !== undefined) return readSection(section);
    return readRows(text!);
  }

  return { hasText, read };
}
