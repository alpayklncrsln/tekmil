import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { Locator } from "./locator.js";
import type { Target, TargetMark } from "./page-api.js";

export function createIdentity({ isVisible, allElements }: Dom, { kindOf }: Controls, { locate, targetOf }: Locator) {
  const TEST_ATTRIBUTES = ["data-testid", "data-test", "data-test-id", "data-qa", "data-cy"];
  const GENERATED = /\d{4,}|^[:_«]|[:»]$|(?=[a-f\d]*\d)[a-f\d]{8,}|^(?:ember|react|radix|mui|headlessui|mat-|cdk-)/i;

  function steady(element: Element, attribute: string): string | undefined {
    const value = element.getAttribute(attribute)?.trim();
    return value && !GENERATED.test(value) ? value : undefined;
  }

  function addressOf(element: Element): string | undefined {
    if (element.localName !== "a") return undefined;
    const { protocol, host, pathname, search } = element as HTMLAnchorElement;
    return /^https?:$/.test(protocol) && pathname !== "/" && !search && pathname !== location.pathname ? host + pathname : undefined;
  }

  function readMark(element: Element): TargetMark | null {
    const kind = kindOf(element);
    if (!kind) return null;
    const test = TEST_ATTRIBUTES.map((attribute) => steady(element, attribute)).find((value) => value !== undefined);
    const strong = { id: steady(element, "id"), name: steady(element, "name"), test, address: addressOf(element) };
    if (Object.values(strong).every((value) => value === undefined)) return null;
    return { kind, tag: element.localName, type: element.getAttribute("type") ?? "", form: element.closest("form")?.getAttribute("id") ?? "", ...strong };
  }

  function markOf(target: Target): TargetMark | null {
    const element = locate(target);
    if (!(element instanceof Element)) return null;
    const mark = readMark(element);
    return mark && listByMark(mark).length === 1 ? mark : null;
  }

  function listByMark(mark: TargetMark): Element[] {
    const wanted = JSON.stringify(mark);
    return allElements().filter((element) => element.localName === mark.tag && JSON.stringify(readMark(element)) === wanted && isVisible(element));
  }

  function findByMark(mark: TargetMark): Target | null {
    const found = listByMark(mark);
    return found.length === 1 ? targetOf(found[0]) : null;
  }

  return { markOf, findByMark };
}
