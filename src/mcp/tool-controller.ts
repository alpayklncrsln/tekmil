import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { BROWSER_NAMES } from "../browser/installed-browsers.js";
import type { Settings } from "../config/settings.js";
import { renderHtmlReport } from "../reporting/html-report.js";
import { createRecord, type RunRecord } from "../reporting/run-record.js";
import { ICON_ADDRESS, ICON_SIZE, ICON_TYPE } from "../shared/icon.js";
import { fileNameSchema, NamedFiles } from "../shared/named-files.js";
import { RecordingAlbum } from "../tasks/recording.js";
import { Film } from "../tasks/film.js";
import { askFirst, requireAllowed } from "../tasks/job-permissions.js";
import { JobHistory } from "../tasks/job-history.js";
import { fillInputs, findInputs, SavedJobs } from "../tasks/saved-jobs.js";
import { viewPage } from "../tasks/task-runner.js";
import { describeStep } from "../timeline/step-label.js";
import { announceCompactSchemas } from "./compact-schemas.js";
import { type SavedWork, describeTopics, writeInstructions, renderTopic, TOPIC_NAMES } from "./guide.js";
import { adviseOnConnection, describeSessions } from "./connection-advice.js";
import { renderPageData, renderPageText, renderReport } from "./report-view.js";
import { executeRun } from "./run-executor.js";
import type { SessionProvider } from "./session-provider.js";
import { stepListSchema, type Step } from "../tasks/steps.js";
import { TimelineController } from "./timeline-controller.js";

const RUN_DESCRIPTION = "Runs the steps in order and returns one short report. Stops at the first problem and returns the reason, candidates and page view. "
  + "Elements are found by their visible name. Every step, every `read` and the view at the end already wait for elements, loading and answers, so add no waits between steps. "
  + 'Example: [{"goto":"https://…"},{"type":{"field":"Name","text":"Test"}},{"click":{"button":"Send"}},{"wait":{"text":"Thank you"}}]';

const CLI = fileURLToPath(new URL("../cli.js", import.meta.url));

function describeSaved(name: string, steps: Step[], hidden: string[]): string[] {
  const inputs = [...new Set([...findInputs(steps), ...hidden])];
  const values = inputs.map((input) => ` --input "${input}=…"`).join("");
  return [...describeHidden(hidden), `saved; the user can repeat it without AI: node "${CLI}" "${name}"${values}${inputs.length ? ", or --from rows.csv for one run per row" : ""}`];
}

const describeHidden = (names: string[]) => (names.length ? [`not stored in the job: ${names.map((name) => `"${name}"`).join(", ")}; give it in \`inputs\` when you run the job again`] : []);
async function saveVideo(name: string, film: Film, { reports }: Settings): Promise<string> {
  const video = film.finish();
  if (!video) return "no video: no page was open during the run";
  const path = await new NamedFiles(reports.directory, "reports", ".webm").write(name, video.toString("base64"), "base64");
  return `video ${path}${film.isFull ? " (cut short, recording.maxVideoMegabytes is reached)" : ""}`;
}

const textContent = (text: string) => [{ type: "text" as const, text }];

export function createServer(sessions: SessionProvider, settings: Settings, savedWork?: SavedWork): McpServer {
  const server = new McpServer({ name: "tekmil", title: "Tekmil", version: "0.4.0", icons: [{ src: ICON_ADDRESS, mimeType: ICON_TYPE, sizes: [ICON_SIZE] }] }, { instructions: writeInstructions(settings, savedWork) + adviseOnConnection(settings) });
  announceCompactSchemas(server);
  const sessionSchema = z.string().min(1).max(40).optional().describe(describeSessions(settings));
  const timeline = new TimelineController(sessions, settings);
  const jobs = new SavedJobs(settings.jobs);
  timeline.register(server);

  timeline.attachCard(server.registerTool("run", {
    description: RUN_DESCRIPTION,
    inputSchema: {
      steps: stepListSchema.optional().describe("Required unless `saved` is given"),
      saved: fileNameSchema.optional().describe("Runs the job saved under this name instead of `steps`"),
      inputs: z.record(z.string(), z.string()).optional().describe("Values for the {{name}} places in the steps, so that a saved job can be run with others each time; they are not saved"),
      saveAs: fileNameSchema.optional().describe("Saves the steps under this name if they all succeed; only when the user wants to keep them. Passwords are not stored; replay asks for them in `inputs`"),
      reportAs: fileNameSchema.optional().describe("Also writes an HTML test report for people under this name; only when the user wants one"),
      record: z.boolean().optional().describe("Adds a picture of every step to the `reportAs` report"),
      videoAs: fileNameSchema.optional().describe("Also saves a video of the run under this name; only when the user wants one"),
      browsers: z.array(z.enum(BROWSER_NAMES)).min(1).max(BROWSER_NAMES.length).optional().describe("Runs the whole job once in each of these; omit for the user's own choice"),
      session: sessionSchema,
      endSession: z.boolean().optional().describe("Closes the session afterwards, with its page and cookies, to make room for others"),
      includeView: z.boolean().optional().describe("Return the page view even when everything succeeds"),
      continues: z.boolean().optional().describe("True when this belongs to the same job as the previous run, such as steps the user added"),
    },
    ...timeline.toolMetadata,
  }, async ({ steps: given, saved, inputs, saveAs, reportAs, record, videoAs, endSession, browsers = [undefined], session, includeView, continues }, { _meta, sendNotification, signal }) => {
    if ((given === undefined) === (saved === undefined)) throw new Error("Give either `steps` or `saved`");
    if (record && !reportAs) throw new Error("`record` needs `reportAs`, the report that shows the pictures");
    const permission = saved === undefined ? "run" : requireAllowed(saved, settings.jobs);
    const template = given ?? await jobs.load(saved!);
    const filled = saved || inputs ? fillInputs(template, inputs ?? {}) : template;
    const steps = permission === "ask" ? askFirst(saved!, filled, settings.timeline.language) : filled;
    const memory = saved === undefined ? (saveAs === undefined ? undefined : jobs.createMemory()) : await jobs.recall(saved, steps.length - filled.length);
    const progressToken = _meta?.progressToken;
    const announce = (index: number) => {
      if (progressToken === undefined) return;
      const params = { progressToken, progress: index + 1, total: steps.length, message: describeStep(steps[index], settings.timeline.language) };
      sendNotification({ method: "notifications/progress", params }).catch(() => {});
    };
    const responses: string[] = [];
    const statuses: string[] = [];
    const records: RunRecord[] = [];
    const album = record ? new RecordingAlbum(settings.recording) : undefined;
    const film = videoAs ? new Film(settings.recording) : undefined;
    let metadata = {};
    for (const [index, browser] of browsers.entries()) {
      const run = timeline.track(steps, { session, announce, recording: album?.open(), memory, film });
      signal.addEventListener("abort", () => run.control.apply({ action: "stop" }));
      const report = timeline.addReruns(await executeRun(sessions, run, includeView, browser, continues));
      if (saved) await new JobHistory(settings).add(saved, run, report).catch(() => {});
      const response = `${browser ? `${browser}: ` : ""}${renderReport(report)}`;
      const request = index === 0 ? { steps: given, saved, inputs, session, browsers: browser && browsers, includeView, continues } : { continues: true };
      metadata = timeline.complete(run, request, report, response);
      responses.push(response);
      if (reportAs) records.push(await createRecord([saved ?? reportAs, browser].filter(Boolean).join(" · "), steps, run.control, report, settings.timeline.language, sessions.current(session)));
      statuses.push(report.status);
      if (report.user?.stopped || report.status === "handover" || report.status === "input") break;
    }
    const isDone = statuses.every((status) => status === "done");
    if (saved && memory && isDone) responses.push(...await jobs.keep(saved, template, memory).catch(({ message }: Error) => [`"${saved}" worked but its repair was not saved: ${message}`]));
    if (saveAs && isDone) {
      const isReplaced = await jobs.has(saveAs);
      const saving = jobs.save(saveAs, memory?.applyTo(template) ?? template, sessions.current(session)?.typedSecrets, memory);
      responses.push(...await saving.then((hidden) => [...(isReplaced ? [`replaced the earlier job "${saveAs}"`] : []), ...describeSaved(saveAs, template, hidden)], ({ message }: Error) => [`not saved as "${saveAs}": ${message}`]));
    }
    if (endSession) await sessions.end(session);
    if (reportAs) responses.push(`report ${await new NamedFiles(settings.reports.directory, "reports", ".html").write(reportAs, renderHtmlReport(records, settings.timeline.language))}`);
    if (videoAs) responses.push(await saveVideo(videoAs, film!, settings));
    return { content: textContent(responses.join("\n")), isError: statuses.includes("stopped"), ...metadata };
  }));

  server.registerTool("look", {
    description: "Returns the open page as plain text with its interactive elements.",
    inputSchema: { session: sessionSchema, picture: z.boolean().optional().describe("Returns a picture instead, only for what text cannot show, such as a game, map or chart") },
  }, async ({ session, picture }) => {
    const opened = await sessions.get(session);
    if (picture) {
      const frame = await opened.remote.capture(settings.timing.navigationTimeoutMs);
      return frame ? { content: [{ type: "image" as const, data: frame.image, mimeType: "image/jpeg" }] } : { content: textContent("No page is open") };
    }
    const response = renderPageData(await viewPage(opened));
    timeline.noteLook(response);
    return { content: textContent(response) };
  });

  server.registerTool("inspect", {
    description: "Returns the stack trace and server response of one error from the last report.",
    inputSchema: { error: z.int().min(1).describe("Its number in the report, as in #1") },
  }, async ({ error }) => {
    const entry = timeline.findError(error);
    if (!entry) return { content: textContent("The last report has no such error"), isError: true };
    return { content: textContent(renderPageText(entry.details)) };
  });

  server.registerTool("guide", {
    description: `Returns advice and ready recipes for a kind of task. ${describeTopics()}`,
    inputSchema: { topic: z.enum(TOPIC_NAMES) },
    annotations: { readOnlyHint: true },
  }, ({ topic }) => ({ content: textContent(renderTopic(topic)) }));

  return server;
}
