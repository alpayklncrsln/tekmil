import type { Session } from "../browser/session.js";
import { StepError } from "./report.js";
import type { StepContext } from "./step-handlers.js";
import type { Step } from "./steps.js";

type RequestInput = Extract<Step, { request: unknown }>["request"];

const MAX_BODY_LENGTH = 1_500;
const BUSY = 429;
const MAX_BUSY_RETRIES = 2;
const DEFAULT_BUSY_WAIT_MS = 2_000;
const MAX_BUSY_WAIT_MS = 30_000;
const MAX_ERROR_LENGTH = 200;

const shorten = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit)}…` : text);

export async function checkApi(session: Session, { name, status, contains, maxMs, ...request }: RequestInput, { data, control }: StepContext): Promise<void> {
  const canRepeat = ["GET", "HEAD"].includes(request.method ?? (request.body === undefined ? "GET" : "POST"));
  let response = await session.sendRequest(request);
  for (let retry = 0; retry < MAX_BUSY_RETRIES && canRepeat && status !== BUSY && response.status === BUSY; retry++) {
    await control.rest(Math.min(response.retryAfterMs ?? DEFAULT_BUSY_WAIT_MS, MAX_BUSY_WAIT_MS));
    response = await session.sendRequest(request);
  }
  if (name) data[name] = [`${response.status}, ${response.durationMs} ms`, shorten(response.body, MAX_BODY_LENGTH)];
  const isExpected = status === undefined ? response.status < 400 : response.status === status;
  const received = `${request.url.split("?")[0]} returned ${response.status}: ${shorten(response.body, MAX_ERROR_LENGTH)}`;
  if (!isExpected) throw new StepError(`${received}${status === undefined ? "" : ` (expected ${status})`}`);
  if (contains !== undefined && !response.body.includes(contains)) throw new StepError(`${received} (expected it to contain ${JSON.stringify(contains)})`);
  if (maxMs !== undefined && response.durationMs > maxMs) throw new StepError(`${request.url.split("?")[0]} took ${response.durationMs} ms (expected at most ${maxMs} ms)`);
}
