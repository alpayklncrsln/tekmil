import { Interruption, PageCrashed } from "./interruption.js";

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type PollOptions<T> = { until: (value: T) => boolean; timeoutMs: number; intervalMs: number; now?: () => number };

export async function poll<T>(attempt: () => Promise<T>, { until, timeoutMs, intervalMs, now = Date.now }: PollOptions<T>): Promise<T> {
  const deadline = now() + timeoutMs;
  for (;;) {
    const outcome = await attempt().then((value) => ({ value }), (error: unknown) => ({ error }));
    if ("error" in outcome && (outcome.error instanceof Interruption || outcome.error instanceof PageCrashed)) throw outcome.error;
    if ("value" in outcome && until(outcome.value)) return outcome.value;
    if (now() >= deadline) {
      if ("error" in outcome) throw outcome.error;
      return outcome.value;
    }
    await sleep(intervalMs);
  }
}
