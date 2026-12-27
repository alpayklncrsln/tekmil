import { spawn, type ChildProcess } from "node:child_process";
import type { Socket } from "node:net";
import { poll } from "../shared/time.js";

const POLL_MS = 50;
const OUTPUT_GRACE_MS = 500;
const MAX_KEPT_OUTPUT = 4_000;
const MAX_REPORTED_LINES = 5;

export class BrowserProcess {
  private output = "";
  private startError?: Error;
  private isOutputComplete = false;

  private constructor(private child: ChildProcess) {
    child.once("error", (error) => { this.startError = error; });
    child.once("close", () => { this.isOutputComplete = true; });
    child.stderr?.setEncoding("utf8").on("data", (text: string) => { this.output = (this.output + text).slice(-MAX_KEPT_OUTPUT); });
    (child.stderr as Socket | null)?.unref();
  }

  static start(executable: string, args: string[]): BrowserProcess {
    return new BrowserProcess(spawn(executable, args, { stdio: ["ignore", "ignore", "pipe"] }));
  }

  get recentOutput(): string {
    return this.output;
  }

  get hasFailed(): boolean {
    return this.startError !== undefined || this.child.signalCode !== null || Boolean(this.child.exitCode);
  }

  async describeFailure(timeoutMs: number): Promise<Error> {
    if (this.startError) return this.startError;
    if (!this.hasFailed) return new Error(`Browser did not start within ${timeoutMs} ms${this.lastLines}`);
    await poll(async () => this.isOutputComplete, { until: Boolean, timeoutMs: OUTPUT_GRACE_MS, intervalMs: POLL_MS });
    const { exitCode, signalCode } = this.child;
    return new Error(`The browser closed right after it was started (${signalCode ?? `exit code ${exitCode}`})${this.lastLines}`);
  }

  async waitForExit(timeoutMs: number): Promise<boolean> {
    return poll(async () => this.child.exitCode !== null || this.child.signalCode !== null, { until: Boolean, timeoutMs, intervalMs: POLL_MS });
  }

  kill(): void {
    this.child.kill();
  }

  private get lastLines(): string {
    const lines = this.output.split("\n").map((line) => line.trim()).filter(Boolean).slice(-MAX_REPORTED_LINES);
    return lines.length ? `. Its last messages:\n${lines.join("\n")}` : "";
  }
}
