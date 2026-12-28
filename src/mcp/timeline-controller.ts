import type { McpServer, RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { NAMED_KEYS } from "../browser/keyboard.js";
import { browserSelectionSchema, WATCH_PLACES, type Settings } from "../config/settings.js";
import type { ErrorEntry } from "../tasks/diagnostics.js";
import { Evidence } from "../tasks/evidence.js";
import type { Report } from "../tasks/report.js";
import { RunControl, type RunOptions } from "../tasks/run-control.js";
import { startsFresh, type Step } from "../tasks/steps.js";
import { RunRegistry, type Run } from "../timeline/run-registry.js";
import type { TimelineResult } from "../timeline/timeline-app.js";
import { renderTimelinePage } from "../timeline/timeline-page.js";
import { renderWatchPage } from "../timeline/watch-page.js";
import { executeRun } from "./run-executor.js";
import type { SessionProvider } from "./session-provider.js";
import { TokenMeter } from "./token-usage.js";
import { createTimelineTools, TIMELINE_TOOL_NAMES, type TimelineTool } from "./timeline-tools.js";
import { WatchServer } from "./watch-server.js";

const RESOURCE_URI = "ui://tekmil/timeline.html";
const RESOURCE_MIME_TYPE = "text/html;profile=mcp-app";
const PROTOCOL_VERSION = "2026-01-26";

const WATCH_DESCRIPTION = "Returns the address of the live view, where the user watches the steps and can step in. "
  + "Unless they follow in the `browser` only, open it in the browser pane beside the chat, if you have one, and keep it open for later runs.";

export type RunRequest = { steps?: Step[]; saved?: string; session?: string; browsers?: unknown[]; includeView?: boolean; continues?: boolean };

export const TIMELINE_RESULT_KEY = "tekmil/timeline";

export class TimelineController {
  private runs = new RunRegistry();
  private tokens = new TokenMeter();
  private reruns: string[] = [];
  private tools: TimelineTool[];
  private takesPictures: boolean;
  private watchServer?: WatchServer;
  private card?: RegisteredTool;
  private showsCards = true;

  constructor(private sessions: SessionProvider, private settings: Settings) {
    this.takesPictures = settings.timeline.pictures === "always";
    this.tools = createTimelineTools(this.runs, sessions, (steps) => this.rerun(steps));
  }

  get toolMetadata(): object {
    return this.settings.timeline.enabled ? { _meta: { ui: { resourceUri: RESOURCE_URI } } } : {};
  }

  attachCard(tool: RegisteredTool): void {
    this.card = tool;
  }

  private updateCards(): void {
    const showsCards = !this.watchServer?.isOpen;
    if (showsCards === this.showsCards) return;
    this.showsCards = showsCards;
    this.card?.update({ _meta: showsCards ? { ui: { resourceUri: RESOURCE_URI } } : {} });
  }

  register(server: McpServer): void {
    const { enabled, pictures } = this.settings.timeline;
    if (!enabled) return;
    const page = this.renderPage();
    server.registerResource("timeline", RESOURCE_URI, { mimeType: RESOURCE_MIME_TYPE }, () => ({
      contents: [{ uri: RESOURCE_URI, mimeType: RESOURCE_MIME_TYPE, text: page }],
    }));
    const offered = this.tools.filter(({ name }) => name !== TIMELINE_TOOL_NAMES.picture || pictures === "always");
    offered.forEach(({ name, inputSchema, handle }) => server.registerTool(name, {
      description: "Used by the timeline view only.",
      inputSchema,
      _meta: { ui: { visibility: ["app"] } },
    }, async (input: unknown) => {
      const { content, structuredContent } = await handle(input);
      return { content, structuredContent: { ...structuredContent, ...(this.watchServer?.isOpen && { isWatched: true }) } };
    }));
    server.registerTool("watch", {
      description: WATCH_DESCRIPTION,
      inputSchema: {
        browser: browserSelectionSchema.optional().describe("Only if the user chose one; used from the next run on"),
        where: z.enum(WATCH_PLACES).optional().describe("Where the user wants to follow: `browser` shows the working tab in a real window in front, `panel` leaves it in the background, `both` shows the two in step"),
        pictures: z.boolean().optional().describe("Photo proof of each step; only if the user asks"),
      },
    }, async ({ browser, where, pictures: isWanted }) => {
      if (browser) await this.sessions.selectBrowser(browser);
      if (where) await this.sessions.showIn(where);
      if (isWanted !== undefined) this.choosePictures(isWanted);
      return { content: [{ type: "text", text: await this.openView() }] };
    });
  }

  get isWatched(): boolean {
    return Boolean(this.watchServer?.isOpen);
  }

  openView(): Promise<string> {
    this.watchServer ??= this.createWatchServer();
    return this.watchServer.start();
  }

  private renderPage(): string {
    const { language, frameIntervalMs } = this.settings.timeline;
    return renderTimelinePage({
      language,
      frameIntervalMs,
      responseTimeoutMs: this.settings.control.responseTimeoutMs,
      resultKey: TIMELINE_RESULT_KEY,
      tools: TIMELINE_TOOL_NAMES,
      protocolVersion: PROTOCOL_VERSION,
      remoteKeys: NAMED_KEYS,
    });
  }

  private createWatchServer(): WatchServer {
    const { language, pictures } = this.settings.timeline;
    return new WatchServer({ watch: renderWatchPage(language), timeline: this.renderPage() }, this.runs, this.tools, {
      describe: () => this.sessions.describeChoices(),
      select: (name) => this.sessions.choose(name),
      canShow: (session) => this.sessions.canShow(session),
      show: (session) => this.sessions.show(session),
    }, {
      describe: () => (pictures === "never" ? undefined : this.takesPictures),
      select: (isWanted) => this.choosePictures(isWanted),
    }, { language, noteViewer: () => this.updateCards() });
  }

  track(steps: Step[], { session, announce, recording, memory, film }: { session?: string } & Partial<Pick<RunOptions, "announce" | "recording" | "memory" | "film">> = {}): Run {
    const { control, timeline } = this.settings;
    const limits = timeline.enabled ? control : { ...control, viewerTimeoutMs: 0 };
    const speed = this.runs.latest?.control.progress.speed;
    const previousErrors = this.runs.find(steps)?.errors ?? [];
    const evidence = timeline.enabled && timeline.pictures !== "never" ? new Evidence(this.settings.recording, () => this.takesPictures) : undefined;
    const run: Run = this.runs.add(steps, new RunControl(steps.length, limits, { announce, speed, previousErrors, recording, evidence, memory, film }), session);
    this.updateCards();
    return run;
  }

  private choosePictures(isWanted: boolean): void {
    this.takesPictures = isWanted && this.settings.timeline.pictures !== "never";
  }

  addReruns(report: Report): Report {
    const reran = this.reruns.splice(0);
    return reran.length ? { ...report, user: { ...report.user, reran } } : report;
  }

  findError(number: number): ErrorEntry | undefined {
    return this.runs.latest?.control.errors[number - 1];
  }

  noteLook(response: string): void {
    this.tokens.addLook({ request: {}, response });
  }

  complete(run: Run, request: RunRequest, { status, progress, reason }: Report, response: string): object {
    const { errors, comparison } = run.control;
    const usage = this.tokens.addRun({ request, response }, run.control.stepViews, { isDone: status === "done", continues: request.continues });
    const metadata = this.publish(run, `${status} ${progress}`, { progress: run.control.progress, reason, usage, errors, comparison });
    return this.settings.timeline.enabled ? metadata : {};
  }

  private publish(run: Run, outcome: string, outcomeDetails: Omit<TimelineResult, "steps" | "canRerun">): object {
    const result: TimelineResult = { ...outcomeDetails, steps: run.steps, canRerun: startsFresh(run.steps) };
    const metadata = { _meta: { [TIMELINE_RESULT_KEY]: result } };
    run.outcome = outcome.split(" ")[0];
    run.result = { content: [{ type: "text", text: outcome }], ...metadata };
    return metadata;
  }

  private rerun(steps: Step[]): void {
    const { latest } = this.runs;
    if (latest?.control.progress.phase !== "finished" || latest.control !== this.runs.find(steps) || !startsFresh(steps)) return;
    const run = this.track(steps, { session: latest.session });
    void executeRun(this.sessions, run).then(({ status, progress, reason }) => {
      const { errors, comparison } = run.control;
      this.reruns.push(`${status} ${progress}, ${errors.length} errors`);
      this.publish(run, `${status} ${progress}`, { progress: run.control.progress, reason, errors, comparison });
    });
  }
}
