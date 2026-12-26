import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { Lookup, PageOptions, Target } from "./page-api.js";

export function createLocator(
  { collapse, normalize, shorten, textOf, isVisible, allElements }: Dom,
  { kindOf, nameOf, isDisabled, describe }: Controls,
  { nameMatching }: PageOptions,
) {
  const MAX_CANDIDATES = 8;
  const CONTEXT_LENGTH = 100;

  function describeInContext(element: Element): string {
    const container = element.closest("tr,li,fieldset,article,section");
    const context = container ? collapse(textOf(container)) : "";
    return describe(element) + (context ? ` — in: ${shorten(context, CONTEXT_LENGTH)}` : "");
  }

  function search(target: Target): { matches: Element[]; similar: Element[] } {
    const kind = (["button", "link", "field", "element"] as const).find((key) => target[key] !== undefined)!;
    const isShortened = target[kind]!.trim().endsWith("…");
    const wanted = normalize(target[kind]!.replace(/…\s*$/, ""));
    const pool = allElements()
      .filter((element) => {
        const actual = kindOf(element);
        return actual !== null && (kind === "element" || actual === kind) && isVisible(element);
      })
      .map((element) => ({ element, name: normalize(nameOf(element)) }));
    const exact = pool.filter(({ name }) => isShortened ? name.startsWith(wanted) : name === wanted);
    const partial = pool.filter(({ name }) => name.includes(wanted));
    const matches = exact.length || nameMatching === "exact" ? exact : partial;
    const similar = partial.length ? partial : pool;
    return { matches: matches.map(({ element }) => element), similar: similar.map(({ element }) => element) };
  }

  function rejection(status: Lookup["status"], elements: Element[]): Lookup {
    return { status, candidates: elements.slice(0, MAX_CANDIDATES).map(describeInContext) };
  }

  function locate(target: Target): Element | Lookup {
    const { matches, similar } = search(target);
    if (matches.length > 1 && !target.nth) return rejection("ambiguous", matches);
    const element = matches[(target.nth ?? 1) - 1];
    if (!element) return rejection("missing", matches.length ? matches : similar);
    return isDisabled(element) ? rejection("disabled", [element]) : element;
  }

  const hasElement = (target: Target) => search(target).matches.length >= (target.nth ?? 1);

  return { locate, rejection, hasElement };
}

export type Locator = ReturnType<typeof createLocator>;
