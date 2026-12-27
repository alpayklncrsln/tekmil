import type { Session } from "../browser/session.js";
import { poll } from "../shared/time.js";
import { newLines } from "./page-view.js";
import type { ReportData } from "./report.js";
import type { Step } from "./steps.js";

export type GivenAnswer = { result: string; view: string; url: string; isLast: boolean };

const WATCHING_KINDS = ["read", "wait", "expect", "script", "collect", "picture", "console", "traffic"];

const withoutNumbers = (line: string) => line.replace(/\d+/g, "#");

export const onlyWatches = (step: Step): boolean => WATCHING_KINDS.some((kind) => kind in step);

export async function addLateAnswer(session: Session, given: GivenAnswer, data: ReportData): Promise<void> {
  const { lateAnswerMs, pollIntervalMs: intervalMs } = session.settings.timing;
  const known = new Set(given.view.split("\n").map(withoutNumbers));
  const findLate = async () => {
    if ((await session.location()).url !== given.url) return "";
    return newLines(given.view, await session.callPage("snapshot")).split("\n").filter((line) => !known.has(withoutNumbers(line))).join("\n");
  };
  const late = await poll(findLate, { until: Boolean, timeoutMs: given.isLast ? lateAnswerMs : 0, intervalMs }).catch(() => "");
  if (late) data[given.result] = `${data[given.result]}\n(a little later) ${late}`;
}
