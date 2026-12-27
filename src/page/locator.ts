import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { Lookup, PageOptions, PictureArea, Target } from "./page-api.js";

export function createLocator(
  { collapse, normalize, shorten, textOf, isVisible, allElements }: Dom,
  { UNNAMED, kindOf, nameOf, isDisabled, describe }: Controls,
  { nameMatching }: PageOptions,
) {
  const MAX_CANDIDATES = 8;
  const CONTEXT_LENGTH = 100;
  const TARGET_NAME_LENGTH = 80;
  const SHOWN_STATE = /\s+\((?:selected|pressed|checked|unchecked|disabled|suggestions)\)\s*$/;
  const TEXTLESS_TAGS = ["html", "head", "body", "script", "style", "noscript", "template", "title", "option"];

  const ownText = (element: Element) => [...element.childNodes].filter(({ nodeType }) => nodeType === Node.TEXT_NODE).map(({ textContent }) => textContent).join(" ");

  function findByText(matchesText: (text: string) => boolean): Element[] {
    const isMatch = (element: Element) => matchesText(normalize(ownText(element))) || matchesText(normalize(element.textContent ?? ""));
    const found = allElements().filter((element) => !TEXTLESS_TAGS.includes(element.localName) && !element.closest("svg") && isMatch(element) && isVisible(element));
    const outer = new Set<Element>();
    for (const element of found) for (let parent = parentOf(element); parent; parent = parentOf(parent)) outer.add(parent);
    return found.filter((element) => !outer.has(element));
  }

  function describeInContext(element: Element): string {
    const container = element.closest("tr,li,fieldset,article,section");
    const context = container ? collapse(textOf(container)) : "";
    const label = kindOf(element) ? describe(element) : `[element: ${shorten(collapse(ownText(element)) || collapse(textOf(element)), TARGET_NAME_LENGTH)}]`;
    return label + (context ? ` — in: ${shorten(context, CONTEXT_LENGTH)}` : "");
  }

  const parentOf = (element: Element) => element.parentElement ?? (element.getRootNode() as ShadowRoot).host ?? null;

  function narrowToSurroundings(elements: Element[], near: string): Element[] {
    const wanted = normalize(near);
    const shared = new Map<Element, number>();
    for (const element of elements) for (let current: Element | null = element; current; current = parentOf(current)) shared.set(current, (shared.get(current) ?? 0) + 1);
    const surrounded = elements.flatMap((element) => {
      let own = element;
      for (let parent = parentOf(own); parent && shared.get(parent) === 1; parent = parentOf(own)) own = parent;
      return normalize(textOf(own)).includes(wanted) ? [{ element, own }] : [];
    });
    const exact = surrounded.filter(({ own }) => [...own.querySelectorAll("*")].some((part) => normalize(part.textContent ?? "") === wanted));
    return (exact.length ? exact : surrounded).map(({ element }) => element);
  }

  function search(target: Target): { matches: Element[]; similar: Element[] } {
    const found = searchExactly(target);
    const kind = (["button", "link", "field", "element"] as const).find((key) => target[key] !== undefined);
    if (found.matches.length || !kind || !SHOWN_STATE.test(target[kind]!)) return found;
    return searchExactly({ ...target, [kind]: target[kind]!.replace(SHOWN_STATE, "") });
  }

  function searchExactly(target: Target): { matches: Element[]; similar: Element[] } {
    if (target.selector !== undefined) {
      const found = [...document.querySelectorAll(target.selector)].filter(isVisible);
      return { matches: target.near === undefined ? found : narrowToSurroundings(found, target.near), similar: [] };
    }
    const kind = (["button", "link", "field", "element"] as const).find((key) => target[key] !== undefined)!;
    const isShortened = target[kind]!.trim().endsWith("…");
    const wanted = normalize(target[kind]!.replace(/…\s*$/, ""));
    const isWanted = (text: string) => isShortened ? text.startsWith(wanted) : text === wanted;
    if (target.byText) {
      const shown = findByText(isWanted);
      return { matches: target.near === undefined ? shown : narrowToSurroundings(shown, target.near), similar: [] };
    }
    const pool = allElements()
      .filter((element) => {
        const actual = kindOf(element);
        return actual !== null && (kind === "element" || actual === kind) && isVisible(element);
      })
      .map((element) => ({ element, name: normalize(nameOf(element) || UNNAMED) }));
    const named = pool.filter(({ name }) => isWanted(name));
    const exact = named.length ? named : pool.filter(({ element }) => wanted !== "" && isWanted(normalize(textOf(element))));
    const partial = pool.filter(({ name }) => name.includes(wanted));
    const found = (exact.length || nameMatching === "exact" ? exact : partial).map(({ element }) => element);
    const matches = target.near === undefined ? found : narrowToSurroundings(found, target.near);
    if (matches.length) return { matches, similar: [] };
    const similar = partial.length ? partial.map(({ element }) => element) : findByText((text) => wanted !== "" && text.includes(wanted) && text.length <= CONTEXT_LENGTH);
    return { matches, similar: similar.length ? similar : pool.map(({ element }) => element) };
  }

  function rejection(status: Lookup["status"], elements: Element[]): Lookup {
    return { status, candidates: elements.slice(0, MAX_CANDIDATES).map(describeInContext) };
  }

  function leadToSamePlace(elements: Element[]): boolean {
    const [first, ...rest] = elements.map((element) => element.closest("a")?.href.split("#")[0] === location.href.split("#")[0] ? "" : element.closest("a")?.href);
    return Boolean(first) && rest.every((address) => address === first);
  }

  const isInWindow = (element: Element) => {
    for (let current: Element | null = element; current; current = parentOf(current)) if (current.matches("dialog:modal,[aria-modal=true]")) return true;
    return false;
  };

  function preferOpenWindow(elements: Element[]): Element[] {
    const inWindow = elements.length > 1 ? elements.filter(isInWindow) : [];
    return inWindow.length ? inWindow : elements;
  }

  function locate(target: Target): Element | Lookup {
    const { matches: found, similar } = search(target);
    const matches = target.nth ? found : preferOpenWindow(found);
    if (matches.length > 1 && !target.nth && !leadToSamePlace(matches)) return rejection("ambiguous", matches);
    const element = matches[(target.nth ?? 1) - 1];
    if (!element) return rejection("missing", matches.length ? matches : similar);
    return isDisabled(element) ? rejection("disabled", [element]) : element;
  }

  const hasElement = (target: Target) => search(target).matches.length >= (target.nth ?? 1);

  function targetAreas(targets: Target[]): PictureArea[] {
    return targets.flatMap((target) => {
      let element: Element | null = search(target).matches[(target.nth ?? 1) - 1] ?? null;
      while (element && !element.getBoundingClientRect().width) element = element.parentElement;
      if (!element) return [];
      const { x, y, width, height } = element.getBoundingClientRect();
      return [{ x, y, width, height }];
    });
  }

  function targetOf(element: Element): Target | null {
    const kind = kindOf(element);
    const name = shorten(nameOf(element), TARGET_NAME_LENGTH);
    if (!kind || !name) return null;
    const target: Target = { [kind]: name };
    const { matches } = search(target);
    const position = matches.indexOf(element) + 1;
    if (position === 0) return null;
    return matches.length > 1 ? { ...target, nth: position } : target;
  }

  return { locate, rejection, hasElement, targetAreas, targetOf };
}

export type Locator = ReturnType<typeof createLocator>;
