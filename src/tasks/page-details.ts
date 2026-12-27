import type { Session } from "../browser/session.js";
import { NamedFiles } from "../shared/named-files.js";
import { StepError, type ReportData } from "./report.js";
import type { Step } from "./steps.js";

type Input<K extends string> = Extract<Step, Record<K, unknown>> extends infer S ? S[K & keyof S] : never;

const MAX_LINES = 50;
const DEFAULT_BODY = 3_000;

function newest(lines: string[]): string[] {
  const hidden = lines.length - MAX_LINES;
  return hidden > 0 ? [`${hidden} earlier ones left out; narrow it with \`contains\``, ...lines.slice(-MAX_LINES)] : lines;
}

export async function reportTraffic(session: Session, { name, contains, body, maxLength = DEFAULT_BODY }: Input<"traffic">, data: ReportData): Promise<void> {
  if (!body) {
    const lines = session.log.traffic(contains);
    data[name] = lines.length ? newest(lines) : "No requests";
    return;
  }
  const content = await session.log.lastBody(contains);
  if (content === undefined) throw new StepError(`No answered request ${contains === undefined ? "yet" : `has "${contains}" in its address`}`, session.log.traffic().slice(-10));
  data[name] = content.length > maxLength ? `${content.slice(0, maxLength)}… (${content.length} characters)` : content;
}

export async function reportConsole(session: Session, { name, contains }: Input<"console">, data: ReportData): Promise<void> {
  const lines = session.log.messages(contains);
  data[name] = lines.length ? newest(lines) : "Nothing in the console";
}

export async function savePicture(session: Session, { name, selector, full }: Input<"picture">, data: ReportData): Promise<void> {
  const area = await session.callPage("pictureArea", { selector, full });
  if (!area) throw new StepError(`Nothing visible matches ${selector}`);
  const files = new NamedFiles(session.settings.data.directory, "data", "");
  data[name] = `${await files.writeNew(name, { ".png": await session.captureArea(area) })}.png`;
}
