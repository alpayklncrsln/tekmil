import type { Dom } from "./dom.js";
import type { ReadRequest, PictureArea } from "./page-api.js";

export function createReader({ collapse, normalize, textOf, isHeading, isVisible, allElements }: Dom) {
  const ITEM_LENGTH = 500;
  const SECTION_LENGTH = 3000;
  const MAX_SELECTED = 50;
  const MAX_ROWS = 20;

  const cut = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit)}… (cut: ${limit} of ${text.length} characters; read more with \`maxLength\`)` : text);
  const itemText = (element: Element, limit = ITEM_LENGTH) => cut(collapse(textOf(element)), limit);
  const unwrap = (items: string[], limit: number) => (items.length > 1 ? items.slice(0, limit) : items[0] || null);

  function hasText(text: string): boolean {
    const shadowTexts = allElements().flatMap(({ shadowRoot }) => [...(shadowRoot?.children ?? [])]).map(textOf);
    const bodyText = document.body ? textOf(document.body) : "";
    return normalize([bodyText, ...shadowTexts].join(" ")).includes(normalize(text));
  }

  function readSelector(selector: string, limit?: number): string | string[] | null {
    const found = [...document.querySelectorAll(selector)];
    const shown = found.filter(isVisible);
    const options = found.filter(({ localName }) => localName === "option");
    const chosen = shown.length ? shown : options;
    return unwrap(chosen.map((element) => itemText(element, limit ?? (chosen.length === 1 ? SECTION_LENGTH : ITEM_LENGTH))), MAX_SELECTED);
  }

  const countVisible = (selector: string) => [...document.querySelectorAll(selector)].filter(isVisible).length;

  function textAfter(start: Element, heading: Element): string {
    const startsNextSection = (element: Element) => [element, ...element.querySelectorAll("h1,h2,h3,h4,h5,h6")]
      .some((candidate) => isHeading(candidate) && candidate.localName <= heading.localName);
    const parts: string[] = [];
    for (let next = start.nextElementSibling; next && !startsNextSection(next); next = next.nextElementSibling) {
      if (isVisible(next)) parts.push(textOf(next).trim());
    }
    return parts.filter(Boolean).join("\n");
  }

  function readSection(title: string, limit = SECTION_LENGTH): string | null {
    const heading = allElements().find((element) => isHeading(element) && isVisible(element) && normalize(textOf(element)) === normalize(title));
    if (!heading) return null;
    for (let start: Element | null = heading; start && start !== document.body; start = start.parentElement) {
      const text = textAfter(start, heading);
      if (text) return cut(text, limit);
      if (start.matches("section,article,main")) return null;
    }
    return null;
  }

  function withNeighbours(element: Element, known: string): Element {
    let wider = element;
    while (normalize(textOf(wider)) === known && wider.parentElement && wider.parentElement !== document.body) wider = wider.parentElement;
    return normalize(textOf(wider)) !== known && textOf(wider).length <= ITEM_LENGTH ? wider : element;
  }

  function readRows(text: string, limit?: number): string | string[] | null {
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
    const rows = roots.flatMap(matchesWithin).map((element) => itemText(withNeighbours(element.closest("tr,li,p,dl") ?? element, wanted), limit));
    return unwrap([...new Set(rows)], MAX_ROWS);
  }

  function read({ text, section, selector, maxLength }: ReadRequest): string | string[] | null {
    if (selector !== undefined) return readSelector(selector, maxLength);
    if (section !== undefined) return readSection(section, maxLength);
    return readRows(text!, maxLength);
  }

  function pictureArea({ selector, full }: { selector?: string; full?: boolean }): PictureArea | null {
    const MAX_SIDE = 16_000;
    const { scrollWidth, scrollHeight } = document.documentElement;
    if (full) return { x: 0, y: 0, width: Math.min(scrollWidth, MAX_SIDE), height: Math.min(scrollHeight, MAX_SIDE) };
    if (selector === undefined) return { x: scrollX, y: scrollY, width: innerWidth, height: innerHeight };
    const { left, top, width, height } = [...document.querySelectorAll(selector)].map((element) => element.getBoundingClientRect()).find((box) => box.width && box.height) ?? {};
    return width && height ? { x: left! + scrollX, y: top! + scrollY, width, height: Math.min(height, MAX_SIDE) } : null;
  }

  return { pictureArea, hasText, countVisible, read };
}
