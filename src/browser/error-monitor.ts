import { poll } from "../shared/time.js";
import type { PageTarget } from "./page-target.js";

export type CodeFrame = { url: string; line: number; column: number; functionName: string };

export type ErrorOrigin = { step?: number; attempt?: number };

export type PageError = ErrorOrigin & { text: string; frames: CodeFrame[]; body?: string; exceptionId?: number };

type TrackedRequest = { label: string; type: string; sentAt: number; origin: ErrorOrigin; frames: CodeFrame[]; error?: PageError; mayBeEmpty?: boolean };

const REPORTED_CONSOLE_TYPES = ["error", "assert"];
const AWAITED_REQUEST_TYPES = ["Fetch", "XHR"];
const MAX_REMEMBERED_ERRORS = 200;
const PENDING_POLL_MS = 25;

const toFrames = (stackTrace: any): CodeFrame[] =>
  (stackTrace?.callFrames ?? []).map(({ url, lineNumber, columnNumber, functionName }: any) => ({ url, line: lineNumber + 1, column: columnNumber + 1, functionName }));

function describeValue({ value, unserializableValue, preview, description, type }: any): string {
  if (preview?.properties && !description?.includes("\n")) {
    const properties = preview.properties.map(({ name, value: property }: any) => (preview.subtype === "array" ? property : `${name}: ${property}`)).join(", ");
    return preview.subtype === "array" ? `[${properties}]` : `{${properties}}`;
  }
  return String(value ?? unserializableValue ?? description?.split("\n")[0] ?? type);
}

export function describeConsoleCall([first, ...rest]: any[]): string {
  if (first?.type !== "string") return [first, ...rest].filter(Boolean).map(describeValue).join(" ");
  const message = first.value.replace(/%[sdifoOc%]/g, (specifier: string) => {
    if (specifier === "%%") return "%";
    if (!rest.length) return specifier;
    const value = describeValue(rest.shift());
    return specifier === "%c" ? "" : value;
  });
  return [message, ...rest.map(describeValue)].join(" ").trim();
}

function describeAddress(url: string, documentUrl: string): string {
  if (!URL.canParse(url)) return url;
  const { origin, pathname, protocol } = new URL(url);
  if (!protocol.startsWith("http")) return `${protocol}…`;
  return URL.canParse(documentUrl) && new URL(documentUrl).origin === origin ? pathname : origin + pathname;
}

export class ErrorMonitor {
  readonly documents = new Set<string>();
  private errors: PageError[] = [];
  private requests = new Map<string, TrackedRequest>();
  private pendingBodies = 0;
  private sent = 0;
  private unanswered = 0;
  private prepared: ErrorOrigin = {};
  private acting: ErrorOrigin = {};

  private constructor(private target: PageTarget) {}

  static async attach(target: PageTarget): Promise<ErrorMonitor> {
    const monitor = new ErrorMonitor(target);
    monitor.watchExceptions();
    monitor.watchConsole();
    monitor.watchRequests();
    await Promise.all([target.send("Log.enable"), target.followChildren()]);
    return monitor;
  }

  beginRun(): void {
    this.prepared = {};
    this.acting = {};
    this.errors.forEach((error) => Object.assign(error, { step: undefined, attempt: undefined }));
  }

  prepareStep(step: number, attempt?: number): void {
    this.prepared = { step, attempt };
  }

  beginAction(): void {
    this.acting = this.prepared;
  }

  get sentRequests(): number {
    return this.sent;
  }

  get unansweredRequests(): number {
    return this.unanswered;
  }

  isAwaitingAnswer(longestMs: number): boolean {
    return [...this.requests.values()].some(({ type, sentAt }) => AWAITED_REQUEST_TYPES.includes(type) && Date.now() - sentAt < longestMs);
  }

  get isFetching(): boolean {
    return [...this.requests.values()].some(({ type }) => AWAITED_REQUEST_TYPES.includes(type));
  }

  async takeErrors(pendingTimeoutMs: number): Promise<PageError[]> {
    await poll(async () => !this.isFetching && this.pendingBodies === 0, { until: Boolean, timeoutMs: pendingTimeoutMs, intervalMs: PENDING_POLL_MS });
    return this.errors.splice(0);
  }

  private add(error: PageError): PageError {
    this.errors.push(error);
    if (this.errors.length > MAX_REMEMBERED_ERRORS) this.errors.splice(MAX_REMEMBERED_ERRORS / 2, 1);
    return error;
  }

  private watchExceptions(): void {
    this.target.onAnywhere("Runtime.exceptionThrown", ({ exceptionDetails }) => {
      const { text, exception, exceptionId, stackTrace, url, lineNumber, columnNumber } = exceptionDetails;
      const cause = exception ? describeValue({ ...exception, preview: exception.subtype === "error" ? undefined : exception.preview }) : "";
      const frames = toFrames(stackTrace);
      this.add({
        text: [text.replace(/^Uncaught$/, ""), cause].filter(Boolean).join(" "),
        frames: frames.length || !url ? frames : [{ url, line: lineNumber + 1, column: columnNumber + 1, functionName: "" }],
        ...this.acting,
        exceptionId,
      });
    });
    this.target.onAnywhere("Runtime.exceptionRevoked", ({ exceptionId }) => {
      this.errors = this.errors.filter((error) => error.exceptionId !== exceptionId);
    });
  }

  private watchConsole(): void {
    this.target.onAnywhere("Runtime.consoleAPICalled", ({ type, args, stackTrace }) => {
      if (REPORTED_CONSOLE_TYPES.includes(type)) this.add({ text: `console.${type}: ${describeConsoleCall(args)}`, frames: toFrames(stackTrace), ...this.acting });
    });
    this.target.on("Log.entryAdded", ({ entry }) => {
      if (entry.level === "error" && entry.source === "security" && !entry.text.startsWith("Mixed Content")) this.add({ text: entry.text, frames: toFrames(entry.stackTrace), ...this.acting });
    });
  }

  private watchRequests(): void {
    this.target.on("Network.requestWillBeSent", ({ requestId, request, type, frameId, documentURL, initiator }) => {
      if (type === "Document") this.documents.add(request.url.split("#")[0]);
      const isMainDocument = type === "Document" && frameId === this.target.mainFrameId;
      if (isMainDocument) this.sent++;
      if (isMainDocument || type === "Preflight" || /\/favicon\.ico$/.test(request.url.split("?")[0])) return;
      const label = `${request.method} ${describeAddress(request.url, documentURL)}`;
      if (AWAITED_REQUEST_TYPES.includes(type)) this.sent++;
      this.requests.set(requestId, { label, type, sentAt: Date.now(), origin: this.acting, frames: toFrames(initiator?.stack) });
    });
    this.target.on("Network.responseReceived", ({ requestId, response }) => {
      const request = this.requests.get(requestId);
      if (!request) return;
      request.mayBeEmpty = response.status === 200 && request.label.startsWith("GET ");
      if (response.status >= 400) request.error = this.addRequestError(request, `returned ${response.status}`);
    });
    this.target.on("Network.dataReceived", ({ requestId, dataLength }) => {
      const request = this.requests.get(requestId);
      if (request && dataLength) request.mayBeEmpty = false;
    });
    this.target.on("Network.loadingFinished", ({ requestId }) => {
      const { error, mayBeEmpty, type } = this.requests.get(requestId) ?? {};
      this.requests.delete(requestId);
      if (mayBeEmpty && AWAITED_REQUEST_TYPES.includes(type!)) this.unanswered++;
      if (error) this.readBody(requestId, error);
    });
    this.target.on("Network.loadingFailed", ({ requestId, errorText, canceled, blockedReason, corsErrorStatus }) => {
      const request = this.requests.get(requestId);
      this.requests.delete(requestId);
      if (!request || request.error || canceled || blockedReason === "inspector" || errorText === "net::ERR_BLOCKED_BY_CLIENT") return;
      this.addRequestError(request, corsErrorStatus ? `was blocked by CORS (${corsErrorStatus.corsError})` : `failed: ${blockedReason ?? errorText}`);
    });
  }

  private addRequestError({ label, type, origin, frames }: TrackedRequest, outcome: string): PageError {
    if (AWAITED_REQUEST_TYPES.includes(type)) this.unanswered++;
    return this.add({ text: `${label} ${outcome}`, frames, ...origin });
  }

  private async readBody(requestId: string, error: PageError): Promise<void> {
    this.pendingBodies++;
    try {
      const { body, base64Encoded } = await this.target.send("Network.getResponseBody", { requestId });
      if (!base64Encoded) error.body = body;
    } catch {
      error.body = undefined;
    } finally {
      this.pendingBodies--;
    }
  }
}
