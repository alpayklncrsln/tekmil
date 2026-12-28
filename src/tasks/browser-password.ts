import type { Session } from "../browser/session.js";
import type { Target } from "../page/page-api.js";
import { poll, sleep } from "../shared/time.js";
import { MissingInput } from "./report.js";
import type { RunControl } from "./run-control.js";

const FILLING_TIMEOUT_MS = 2_000;
const CHECK_MS = 200;
const NEUTRAL_KEY = "Tab";

export async function awaitBrowserPassword(session: Session, target: Target & { field: string }, point: { x: number; y: number }, control: RunControl, question: string): Promise<void> {
  const readFilling = () => session.readFilling(target);
  const isReady = await poll(readFilling, { until: (filling) => filling !== "empty", timeoutMs: FILLING_TIMEOUT_MS, intervalMs: CHECK_MS }) !== "empty";
  if (!isReady) {
    await session.click(point.x, point.y);
    await askWhileEmpty(readFilling, control, question);
    if (await readFilling() === "empty") throw new MissingInput([target.field]);
  }
  await session.pressKey(NEUTRAL_KEY);
}

async function askWhileEmpty(readFilling: () => Promise<string>, control: RunControl, question: string): Promise<void> {
  let isAnswered = false;
  const answered = control.ask(question).finally(() => { isAnswered = true; });
  const watching = (async () => {
    while (!isAnswered) {
      if (await readFilling().catch(() => "empty") === "browser" && !isAnswered) return control.apply({ action: "answer", text: "" });
      await sleep(CHECK_MS);
    }
  })();
  await answered;
  await watching;
}
