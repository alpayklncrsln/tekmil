import type { Session } from "../browser/session.js";
import type { PixelDifference } from "../page/page-api.js";
import { NamedFiles } from "../shared/named-files.js";
import { poll } from "../shared/time.js";
import { StepError } from "./report.js";

type Comparison = { name: string; update?: boolean; ignore?: string[] };

const CAPTURE_INTERVAL_MS = 250;

async function captureSettled(session: Session, timeoutMs: number): Promise<string> {
  let previous = "";
  let current = await session.captureScreenshot();
  await poll(async () => {
    [previous, current] = [current, await session.captureScreenshot()];
    return previous === current;
  }, { until: Boolean, timeoutMs, intervalMs: CAPTURE_INTERVAL_MS });
  return current;
}

async function compareScreen(session: Session, { name, update }: Comparison): Promise<string> {
  const { visual: { directory, tolerance }, timing: { waitTimeoutMs: timeoutMs } } = session.settings;
  const files = new NamedFiles(directory, "baselines", ".png");
  const baseline = update ? undefined : await files.read(name, "base64");
  if (baseline === undefined) {
    await files.write(name, await captureSettled(session, timeoutMs), "base64");
    return "saved as the reference";
  }
  const { ratio, area }: PixelDifference = await poll(async () => session.callPage("comparePixels", baseline, await session.captureScreenshot()), {
    until: (difference) => difference.ratio <= tolerance,
    timeoutMs,
    intervalMs: CAPTURE_INTERVAL_MS,
  });
  if (ratio > tolerance) throw new StepError(`"${name}" looks different: ${(ratio * 100).toFixed(2)}% of the screen changed at ${area}`);
  return "same as the reference";
}

export async function compareWithBaseline(session: Session, comparison: Comparison): Promise<string> {
  const { ignore = [] } = comparison;
  if (ignore.length) await session.callPage("hideElements", ignore);
  try {
    return await compareScreen(session, comparison);
  } finally {
    if (ignore.length) await session.callPage("hideElements", []).catch(() => {});
  }
}
