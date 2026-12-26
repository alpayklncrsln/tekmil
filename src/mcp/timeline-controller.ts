import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describeBrowserOptions } from "../browser/browser-choice.js";
import { REMOTE_KEYS } from "../browser/remote-control.js";
import { browserSelectionSchema, type Settings } from "../config/settings.js";
import type { Report } from "../tasks/report.js";
import { RunControl } from "../tasks/run-control.js";
import type { Step } from "../tasks/steps.js";
import { RunRegistry, type Run } from "../timeline/run-registry.js";
import type { TimelineResult } from "../timeline/timeline-app.js";
import { renderTimelinePage } from "../timeline/timeline-page.js";
import { renderWatchPage } from "../timeline/watch-page.js";
import type { SessionProvider } from "./session-provider.js";
import { TokenMeter } from "./token-usage.js";
import { createTimelineTools, TIMELINE_TOOL_NAMES, type TimelineTool } from "./timeline-tools.js";
import { WatchServer } from "./watch-server.js";

const RESOURCE_URI = "ui://tekmil/timeline.html";
const RESOURCE_MIME_TYPE = "text/html;profile=mcp-app";
const PROTOCOL_VERSION = "2026-01-26";

const WATCH_DESCRIPTION = "Returns the address of the live view, where the user watches the browser and the steps, and can pause, stop, block or step in. "
  + "If you have a browser pane that the user sees beside the chat, open the address there and keep it open. It stays valid for later runs.";

export type RunRequest = { steps: Step[]; includeView?: boolean; continues?: boolean };

export const TIMELINE_RESULT_KEY = "tekmil/timeline";

export class TimelineController {
  private runs = new RunRegistry();
  private tokens = new TokenMeter();
  private tools: TimelineTool[];

  constructor(private sessions: SessionProvider, private settings: Settings) {
    this.tools = createTimelineTools(this.runs, sessions);
  }

  get toolMetadata(): object {
    return this.settings.timeline.enabled ? { _meta: { ui: { resourceUri: RESOURCE_URI } } } : {};
  }

  register(server: McpServer): void {
    const { enabled, language, frameIntervalMs } = this.settings.timeline;
    if (!enabled) return;
    const page = renderTimelinePage({
      language,
      frameIntervalMs,
      responseTimeoutMs: this.settings.control.responseTimeoutMs,
      resultKey: TIMELINE_RESULT_KEY,
      tools: TIMELINE_TOOL_NAMES,
      protocolVersion: PROTOCOL_VERSION,
      remoteKeys: REMOTE_KEYS,
    });
    server.registerResource("timeline", RESOURCE_URI, { mimeType: RESOURCE_MIME_TYPE }, () => ({
      contents: [{ uri: RESOURCE_URI, mimeType: RESOURCE_MIME_TYPE, text: page }],
    }));
    this.tools.forEach(({ name, inputSchema, handle }) => server.registerTool(name, {
      description: "Used by the timeline view only.",
      inputSchema,
      _meta: { ui: { visibility: ["app"] } },
    }, handle));
    const watchServer = new WatchServer({ watch: renderWatchPage(language), timeline: page }, this.runs, this.tools, {
      describe: () => describeBrowserOptions(this.settings.browser),
      select: (name) => this.sessions.selectBrowser(name),
    });
    server.registerTool("watch", {
      description: WATCH_DESCRIPTION,
      inputSchema: { browser: browserSelectionSchema.optional().describe("Switches the browser from the next run on; only when the user chose one") },
    }, async ({ browser }) => {
      if (browser) await this.sessions.selectBrowser(browser);
      return { content: [{ type: "text", text: await watchServer.start() }] };
    });
  }

  track(steps: Step[], announce: (index: number) => void): Run {
    const { control, timeline } = this.settings;
    const limits = timeline.enabled ? control : { ...control, viewerTimeoutMs: 0 };
    const speed = this.runs.latest?.control.progress.speed;
    return this.runs.add(steps, new RunControl(steps.length, limits, announce, speed));
  }

  noteLook(response: string): void {
    this.tokens.addLook({ request: {}, response });
  }

  complete(run: Run, request: RunRequest, { status, progress, reason }: Report, response: string): object {
    const stepViews = [...run.control.pagesAfterSteps].map(([index, page]) => ({ step: run.steps[index], page }));
    const usage = this.tokens.addRun({ request, response }, stepViews, { isDone: status === "done", continues: request.continues });
    const result: TimelineResult = { progress: run.control.progress, reason, usage };
    const metadata = { _meta: { [TIMELINE_RESULT_KEY]: result } };
    run.result = { content: [{ type: "text", text: `${status} ${progress}` }], ...metadata };
    return this.settings.timeline.enabled ? metadata : {};
  }
}
