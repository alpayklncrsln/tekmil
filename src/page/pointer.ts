import type { Dom } from "./dom.js";
import type { Form } from "./form.js";
import type { Locator } from "./locator.js";
import type { Lookup, ScrollDestination, Target } from "./page-api.js";

export function createPointer({ collapse, shorten, textOf }: Dom, { locate, targetOf }: Locator, { emptyRequiredFields }: Form) {
  const CLICK_EVENTS = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
  const GUARD_MS = 5_000;
  const GUARD = Symbol.for("tekmil.click");
  const guards = window as unknown as Record<symbol, { aim: number; isExpired: boolean; isMissed: boolean; hasArrived: boolean; isLost: boolean; isPressed: boolean; remove: () => void } | undefined>;
  const STABILITY_CHECKS = 20;
  const STABILITY_INTERVAL_MS = 25;
  const COVER_TEXT_LENGTH = 80;
  const WINDOW_TEXT_LENGTH = 200;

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

  function findCloser(top: Element): Target | undefined {
    let notice: Element | null = top;
    while (notice && !["fixed", "sticky"].includes(getComputedStyle(notice).position) && !notice.matches("dialog,[role=dialog]")) notice = notice.parentElement;
    const [button] = [...(notice?.querySelectorAll("button,[role=button]") ?? [])].filter((element) => element.checkVisibility());
    return (button && targetOf(button)) ?? undefined;
  }

  async function prepareClick(target: Target): Promise<Lookup> {
    const element = locate(target);
    if (!(element instanceof Element)) return element;
    if (!isReachable(element)) element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    await waitUntilStill(element);
    const { x, y } = visibleCenter(element);
    const top = topmostAt(x, y);
    if (receivesClick(element, top)) return { status: "found", x, y };
    return { status: "covered", closer: top ? findCloser(top) : undefined, candidates: top ? [`<${top.localName}> ${shorten(collapse(textOf(top)), COVER_TEXT_LENGTH)}`] : [] };
  }

  function guardClick(element: Element, target: Target): number {
    guards[GUARD]?.remove();
    let isJudged = false;
    const isAimed = (event: Event) => {
      const current = element.isConnected ? element : locate(target);
      return current instanceof Element && [current, ...((current as HTMLInputElement).labels ?? [])].some((receiver) => event.composedPath().includes(receiver));
    };
    const judge = (event: Event) => {
      if (!event.isTrusted && !(globalThis as any).tekmilPage?.hasSent(event)) return;
      guard.hasArrived = true;
      if (!isJudged) guard.isMissed = !isAimed(event);
      isJudged = true;
      guard.isPressed = !guard.isMissed;
      if (guard.isMissed) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      if (event.type === "click") {
        guard.isLost = !isAimed(event);
        guard.remove();
      }
    };
    const guard = { aim: Math.random(), isExpired: false, isMissed: false, hasArrived: false, isLost: true, isPressed: false, remove: () => CLICK_EVENTS.forEach((type) => removeEventListener(type, judge, true)) };
    guards[GUARD] = guard;
    CLICK_EVENTS.forEach((type) => addEventListener(type, judge, { capture: true, passive: false }));
    setTimeout(() => {
      guard.isExpired = !guard.hasArrived;
      guard.remove();
    }, GUARD_MS);
    return guard.aim;
  }

  async function aimClick(target: Target): Promise<Lookup> {
    const lookup = await prepareClick(target);
    const element = lookup.status === "found" ? locate(target) : undefined;
    if (!(element instanceof Element)) return element ?? lookup;
    const emptyFields = emptyRequiredFields(target);
    return { ...lookup, emptyFields, aim: guardClick(element, target) };
  }

  function clickOutcome(aim: number): "missed" | "lost" | "delivered" {
    const guard = guards[GUARD];
    if (guard?.aim !== aim) return "delivered";
    guard.remove();
    guards[GUARD] = undefined;
    if (guard.isExpired) return "lost";
    if (guard.isMissed || !guard.hasArrived) return "missed";
    return guard.isLost && guard.isPressed ? "lost" : "delivered";
  }

  function findScroller(): Element {
    const page = document.scrollingElement ?? document.documentElement;
    if (page.scrollHeight > innerHeight) return page;
    for (let element = topmostAt(innerWidth / 2, innerHeight / 2); element; element = element.parentElement) {
      if (element.scrollHeight > element.clientHeight && /auto|scroll/.test(getComputedStyle(element).overflowY)) return element;
    }
    return page;
  }

  function scroll(destination: ScrollDestination): void {
    const scroller = findScroller();
    const { scrollTop, clientHeight, scrollHeight } = scroller;
    const screenful = clientHeight * 0.9;
    const top = { up: scrollTop - screenful, down: scrollTop + screenful, top: 0, bottom: scrollHeight }[destination];
    scroller.scrollTo({ top, behavior: "instant" });
  }

  function openWindow(): string | null {
    const isWindow = (element: Element) => {
      if (element.matches("dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]")) return true;
      return getComputedStyle(element).position === "fixed" && element.querySelector("button,[role=button]") !== null && !element.querySelector("main,h1,nav");
    };
    for (let element = topmostAt(innerWidth / 2, innerHeight / 2); element && element !== document.body; element = element.parentElement) {
      if (isWindow(element)) return shorten(collapse(textOf(element)), WINDOW_TEXT_LENGTH) || null;
    }
    return null;
  }

  return { openWindow, prepareClick, aimClick, clickOutcome, scroll };
}
