import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import { settingsSchema } from "../src/config/settings.js";
import { TIMELINE_RESULT_KEY } from "../src/mcp/timeline-controller.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { describeStep } from "../src/timeline/step-label.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";
import { startTimelineHost } from "./support/timeline-host.js";

let site: FixtureSite;
let mcp: Awaited<ReturnType<typeof connectMcpClient>>;
let browser: Browser;

before(async () => {
  [site, mcp, browser] = await Promise.all([startFixtureSite(), connectMcpClient(), Browser.launch(settingsSchema.parse({}))]);
});
after(async () => {
  await Promise.all([mcp?.close(), browser?.close()]);
  site?.close();
});

async function watchTimeline(steps: Step[], userScript?: string): Promise<string> {
  const host = await startTimelineHost(mcp, steps, userScript);
  const session = await browser.openSession();
  try {
    assert.equal(host.mimeType, "text/html;profile=mcp-app");
    const report = await runTask(session, [
      { goto: host.url },
      { wait: { text: "result delivered", timeoutMs: 60_000 } },
      { read: { name: "history", selector: "#history" } },
    ]);
    assert.equal(report.status, "done", report.reason);
    return report.data!.history as string;
  } finally {
    await session.close();
    host.close();
  }
}

test("ticks each step while the task is still running", async () => {
  const history = await watchTimeline([
    { goto: `${site.url}/tricky` },
    { click: { button: "Geç" } },
    { click: { button: "giriş" } },
    { wait: { text: "girildi" } },
  ]);
  assert.match(history, /preparing waiting waiting/);
  assert.match(history, /running active waiting waiting waiting/);
  assert.match(history, /running done done active waiting/);
  assert.match(history, /done done done done done$/);
  assert.ok(history.indexOf("running done done active") < history.lastIndexOf("done done done done done"));
});

test("never ticks the step that failed", async () => {
  const history = await watchTimeline([
    { goto: `${site.url}/tricky` },
    { wait: { text: "asla gelmez", timeoutMs: 700 } },
    { click: { button: "Uyar" } },
  ]);
  assert.match(history, /running done active waiting/);
  assert.match(history, /failed done failed skipped$/);
  assert.doesNotMatch(history, /running done done/);
});

test("opens the live browser beside the chat and lets the user step in", async () => {
  const history = await watchTimeline([
    { goto: `${site.url}/remote` },
    { ask: { question: "Adını yazar mısın?", name: "note" } },
    { click: { button: "Say" } },
    { wait: { text: "tık 1 Işıl@" } },
  ], `
    await until(() => view().body.className === "asking");
    find("li").click();
    await until(() => find("#screen").naturalWidth > 0);
    if (requestedMode !== "fullscreen") throw new Error("side panel was not requested");
    const { x, y, width, height } = find("#screen").getBoundingClientRect();
    const point = { clientX: x + width / 2, clientY: y + height / 2 };
    find("#screen").dispatchEvent(new frame.contentWindow.MouseEvent("click", point));
    for (const key of "Işıl@") find("#screen").dispatchEvent(new frame.contentWindow.KeyboardEvent("keydown", { key }));
    await sleep(600);
    find("#answer").value = "tamam";
    find("#resume").click();
  `);
  assert.match(history, /asking done active waiting waiting/);
  assert.match(history, /done done done done done$/);
});

test("blocks a chosen step and pauses from the timeline", async () => {
  const history = await watchTimeline([
    { goto: `${site.url}/form` },
    { wait: { text: "asla gelmez", timeoutMs: 20_000 } },
    { click: { button: "Gönder" } },
  ], `
    await until(() => view().body.className === "running" && find("li.active:nth-child(2)"));
    find("#pause").click();
    await until(() => view().body.className === "paused");
    find("li:nth-child(3) .block").click();
    find("li:nth-child(2) .block").click();
    await until(() => view().querySelectorAll("li.blocked").length === 2);
    find("#resume").click();
  `);
  assert.match(history, /paused done blocked blocked/);
  assert.match(history, /done done blocked blocked$/);
});

test("a stopped run can be ended from the timeline", async () => {
  const history = await watchTimeline([
    { goto: `${site.url}/form` },
    { wait: { text: "asla gelmez", timeoutMs: 20_000 } },
    { click: { button: "Gönder" } },
  ], `
    await until(() => find("li.active:nth-child(2)"));
    find("#pause").click();
    await until(() => view().body.className === "paused" && !find("#stop").hidden);
    find("#stop").click();
  `);
  assert.match(history, /failed done failed skipped$/);
});

test("labels never reveal typed text or address parameters", () => {
  assert.equal(describeStep({ type: { field: "Parola", text: "cok-gizli" } }, "tr"), "“Parola” alanını doldur");
  assert.equal(describeStep({ goto: "https://example.com/form?token=secret" }, "tr"), "example.com/form sayfasını aç");
});

test("sends live progress and keeps timeline data out of the model's text", async () => {
  const messages: (string | undefined)[] = [];
  const steps = [{ goto: `${site.url}/form` }, { type: { field: "Ad", text: "gizli-ad" } }];
  const result = await mcp.client.callTool({ name: "run", arguments: { steps } }, undefined, {
    onprogress: ({ message }) => messages.push(message),
  });
  assert.deepEqual(messages.slice(1), ["“Ad” alanına “gizli-ad” yaz"]);
  assert.equal((result._meta![TIMELINE_RESULT_KEY] as { progress: { durations: number[] } }).progress.durations.length, 2);
  assert.doesNotMatch(JSON.stringify(result.content), /durations/);
});
