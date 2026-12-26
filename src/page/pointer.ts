import type { Dom } from "./dom.js";
import type { Locator } from "./locator.js";
import type { Lookup, Target } from "./page-api.js";

export function createPointer({ collapse, shorten, textOf }: Dom, { locate }: Locator) {
  const STABILITY_CHECKS = 20;
  const STABILITY_INTERVAL_MS = 25;
  const COVER_TEXT_LENGTH = 80;

  async function waitUntilStill(element: Element): Promise<void> {
    let previous = element.getBoundingClientRect();
    for (let check = 0; check < STABILITY_CHECKS; check++) {
      await new Promise((resolve) => setTimeout(resolve, STABILITY_INTERVAL_MS));
      const current = element.getBoundingClientRect();
      const isStill = (["x", "y", "width", "height"] as const).every((side) => current[side] === previous[side]);
      if (isStill) return;
      previous = current;
    }
  }

  function topmostAt(x: number, y: number): Element | null {
    let top = document.elementFromPoint(x, y);
    for (;;) {
      const inner: Element | null = top?.shadowRoot?.elementFromPoint(x, y) ?? null;
      if (!inner || inner === top) return top;
      top = inner;
    }
  }

  function receivesClick(element: Element, top: Element | null): boolean {
    const receivers: Node[] = [element, ...((element as HTMLInputElement).labels ?? [])];
    for (let node: Node | null = top; node; node = node.parentNode ?? (node as ShadowRoot).host ?? null) {
      if (receivers.includes(node)) return true;
    }
    return false;
  }

  function clippingBoxes(element: Element): { left: number; right: number; top: number; bottom: number }[] {
    const boxes = [new DOMRect(0, 0, innerWidth, innerHeight)];
    for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflow !== "visible") boxes.push(parent.getBoundingClientRect());
    }
    return boxes;
  }

  function visibleCenter(element: Element): { x: number; y: number } {
    const boxes = [element.getClientRects()[0] ?? element.getBoundingClientRect(), ...clippingBoxes(element)];
    const middle = (start: "left" | "top", end: "right" | "bottom") =>
      (Math.max(...boxes.map((box) => box[start])) + Math.min(...boxes.map((box) => box[end]))) / 2;
    return { x: middle("left", "right"), y: middle("top", "bottom") };
  }

  function isReachable(element: Element): boolean {
    const { x, y } = visibleCenter(element);
    return receivesClick(element, topmostAt(x, y));
  }

  async function prepareClick(target: Target): Promise<Lookup> {
    const element = locate(target);
    if (!(element instanceof Element)) return element;
    if (!isReachable(element)) element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    await waitUntilStill(element);
    const { x, y } = visibleCenter(element);
    const top = topmostAt(x, y);
    if (receivesClick(element, top)) return { status: "found", x, y };
    return { status: "covered", candidates: top ? [`<${top.localName}> ${shorten(collapse(textOf(top)), COVER_TEXT_LENGTH)}`] : [] };
  }

  return { prepareClick };
}
