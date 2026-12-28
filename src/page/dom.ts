export function createDom() {
  const PRICE = /(?:[$€£₺]\s?\d[\d.,]*|\d[\d.,]*\s?(?:TL|TRY|USD|EUR|GBP|[$€£₺])(?![\p{L}]))/gu;
  const collapse = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  const normalize = (text: string) => collapse(text).replace(/[İIı]/g, "i").toLowerCase().replace(/[\s*:]+$/, "");
  const shorten = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);
  const textOf = (element: Element) => (element as HTMLElement).innerText ?? element.textContent ?? "";
  const isHeading = (element: Element) => /^h[1-6]$/.test(element.localName);

  const isVisible = (element: Element) =>
    element.checkVisibility({ visibilityProperty: true }) && !element.closest("[aria-hidden=true]");

  function allElements(root: Document | ShadowRoot = document): Element[] {
    return [...root.querySelectorAll("*")].flatMap((element) =>
      element.shadowRoot ? [element, ...allElements(element.shadowRoot)] : [element]);
  }

  return { collapse, normalize, shorten, textOf, isHeading, isVisible, allElements, PRICE };
}

export type Dom = ReturnType<typeof createDom>;
