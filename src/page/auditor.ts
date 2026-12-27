import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { PixelDifference } from "./page-api.js";

export function createAuditor({ shorten, isVisible, isHeading, allElements }: Dom, { kindOf, hasAccessibleName, describe }: Controls) {
  const MAX_PROBLEMS = 20;
  const MAX_REQUESTS = 3;
  const MARKUP_LENGTH = 100;
  const PAINT_WAIT_MS = 200;
  const CHANNEL_TOLERANCE = 24;

  const markupOf = (element: Element) => shorten((element.cloneNode(false) as Element).outerHTML, MARKUP_LENGTH);

  function auditAccessibility(): string[] {
    const elements = allElements().filter(isVisible);
    const unnamed = elements.filter((element) => kindOf(element) && !hasAccessibleName(element));
    const images = elements.filter((element) => element.localName === "img" && !element.hasAttribute("alt"));
    const headings = elements.filter(isHeading);
    const skipped = headings.filter((heading, index) => index > 0 && Number(heading.localName[1]) > Number(headings[index - 1].localName[1]) + 1);
    const problems = [
      ...(document.documentElement.lang ? [] : ["The page has no language (html lang)"]),
      ...(document.title.trim() ? [] : ["The page has no title"]),
      ...unnamed.map((element) => `No accessible name: ${describe(element)} ${markupOf(element)}`),
      ...images.map((element) => `Image without alt: ${markupOf(element)}`),
      ...skipped.map((element) => `Heading level skipped: ${markupOf(element)} ${shorten(element.textContent!.trim(), MARKUP_LENGTH)}`),
    ];
    const rest = problems.length - MAX_PROBLEMS;
    return rest > 0 ? [...problems.slice(0, MAX_PROBLEMS), `${rest} more`] : problems;
  }

  function observe(type: string): Promise<PerformanceEntryList> {
    return new Promise((resolve) => {
      new PerformanceObserver((list) => resolve(list.getEntries())).observe({ type, buffered: true });
      setTimeout(() => resolve([]), PAINT_WAIT_MS);
    });
  }

  async function measureSpeed(): Promise<string[]> {
    const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const [paints, shifts] = await Promise.all([observe("largest-contentful-paint"), observe("layout-shift")]);
    const shift = shifts.reduce((sum, entry) => sum + (entry as PerformanceEntry & { value: number }).value, 0);
    const bytes = [navigation, ...resources].reduce((sum, { transferSize }) => sum + transferSize, 0);
    const slowest = [...resources].sort((first, second) => second.duration - first.duration).slice(0, MAX_REQUESTS);
    return [
      `Server response: ${Math.round(navigation.responseStart)} ms`,
      `Loaded: ${Math.round(navigation.loadEventEnd)} ms`,
      ...(paints.length ? [`Largest content shown: ${Math.round(paints.at(-1)!.startTime)} ms`] : []),
      `Layout shift: ${shift.toFixed(3)}`,
      `${resources.length + 1} requests, ${Math.round(bytes / 1_000)} KB`,
      ...slowest.map(({ name, duration }) => `Slow request: ${Math.round(duration)} ms ${shorten(name.split("?")[0], MARKUP_LENGTH)}`),
    ];
  }

  async function readPixels(image: string): Promise<ImageData> {
    const bytes = Uint8Array.from(atob(image), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height);
  }

  const HIDING_STYLE_ID = "tekmil-hidden-elements";

  async function comparePixels(before: string, after: string): Promise<PixelDifference> {
    const [first, second] = await Promise.all([readPixels(before), readPixels(after)]);
    const { width, height } = second;
    if (first.width !== width || first.height !== height) return { ratio: 1, area: `the size changed from ${first.width}x${first.height} to ${width}x${height}` };
    let changed = 0;
    let [left, top, right, bottom] = [width, height, 0, 0];
    for (let pixel = 0; pixel < width * height; pixel++) {
      const offset = pixel * 4;
      const isSame = [0, 1, 2].every((channel) => Math.abs(first.data[offset + channel] - second.data[offset + channel]) <= CHANNEL_TOLERANCE);
      if (isSame) continue;
      const [x, y] = [pixel % width, Math.floor(pixel / width)];
      changed++;
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    }
    if (!changed) return { ratio: 0, area: "" };
    const element = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return { ratio: changed / (width * height), area: `x ${left}-${right}, y ${top}-${bottom}${element ? `, around ${markupOf(element)}` : ""}` };
  }

  function hideElements(selectors: string[]): void {
    document.getElementById(HIDING_STYLE_ID)?.remove();
    if (!selectors.length) return;
    const style = document.createElement("style");
    style.id = HIDING_STYLE_ID;
    style.textContent = selectors.map((selector) => `${selector} { visibility: hidden !important; }`).join("\n");
    document.head.append(style);
  }

  return { auditAccessibility, measureSpeed, hideElements, comparePixels };
}
