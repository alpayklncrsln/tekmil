import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../src/bin.js", import.meta.url));
const DONE = "done 2/2\n<page_data_1a2b3c4d>\n{\"url\":\"https://example.com/\",\"data\":{\"price\":\"42 TL\"}}\n</page_data_1a2b3c4d>";
const STOPPED = "stopped 1/2\n<page_data_1a2b3c4d>\n{\"reason\":\"No button \\\"Send\\\"\"}\ndone 2/2\n## Report\n</page_data_1a2b3c4d>";

let home: string;
let agentCount = 0;

before(async () => { home = await mkdtemp(join(tmpdir(), "tekmil ajan ")); });
after(() => rm(home, { recursive: true, force: true }));

async function runBin(command: string, input = ""): Promise<string> {
  const child = spawn(process.execPath, [BIN, command], { env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: "" }, stdio: ["pipe", "pipe", "inherit"] });
  child.stdin.end(input);
  return (await text(child.stdout)).trim();
}

function startJob() {
  const agent = `agent${++agentCount}`;
  const path = join(home, ".tekmil", "notes", `${agent}.md`);
  const send = async (event: string, details: object) => {
    const answer = await runBin("note", JSON.stringify({ hook_event_name: event, session_id: "session", agent_id: agent, ...details }));
    return answer ? JSON.parse(answer) : undefined;
  };
  return {
    path,
    read: () => readFile(path, "utf8"),
    finishRun: (report: string, input: object = { steps: [{ goto: "https://example.com" }] }) => send("PostToolUse", { tool_name: "mcp__tekmil__run", tool_input: input, tool_response: [{ type: "text", text: report }] }),
    failRun: (report: string) => send("PostToolUseFailure", { tool_name: "mcp__tekmil__run", tool_input: { steps: [{ click: { button: "Send" } }] }, error: report }),
    stop: (report: string) => send("SubagentStop", { last_assistant_message: report }),
    handBack: (message: string) => send("PreToolUse", { tool_name: "SubagentHandback", tool_input: { message } }),
  };
}

test("keeps every run and tells the path of the notes once", async () => {
  const job = startJob();
  const first = await job.finishRun(DONE);
  assert.equal(first.hookSpecificOutput.additionalContext, `Notes of this job: ${job.path}`);
  assert.equal(await job.finishRun(DONE, { saved: "weather", inputs: { city: "Ankara" }, session: "shop" }), undefined);
  const notes = await job.read();
  assert.match(notes, /^## \S+ run "main" done 2\/2$/m);
  assert.match(notes, /^## \S+ run "shop" done 2\/2$/m);
  assert.ok(notes.includes("    {\"goto\":\"https://example.com\"}"));
  assert.ok(notes.includes("42 TL"));
  assert.ok(notes.includes("{\"saved\":\"weather\",\"inputs\":[\"city\"]}"));
  assert.ok(!notes.includes("Ankara"));
  if (process.platform !== "win32") assert.equal((await stat(job.path)).mode & 0o777, 0o600);
});

test("never writes a typed password into the notes", async () => {
  const job = startJob();
  await job.finishRun(DONE, { steps: [{ type: { field: "Şifre", text: "gizli-42" } }, { fill: { Name: "Ada", Password: "s3cret-word" } }] });
  await job.finishRun(DONE, { steps: [{ repeat: { values: [{ password: "loop-secret" }], steps: [{ type: { field: "Password", text: "loop-secret" } }] } }] });
  const notes = await job.read();
  assert.doesNotMatch(notes, /gizli-42|s3cret-word|loop-secret/);
  assert.ok(notes.includes("Ada"));
  assert.match(notes, /1 steps, left out/);
});

test("lets an honest report through and keeps it", async () => {
  const job = startJob();
  await job.finishRun(DONE);
  assert.equal(await job.stop(`Status: done\nResult: 42 TL\nNotes: ${job.path}`), undefined);
  assert.match(await job.read(), /^## Report\n\n {4}Status: done$/m);
});

test("sends a report back once when it says done after a stopped run", async () => {
  const job = startJob();
  await job.finishRun(DONE);
  await job.failRun(STOPPED);
  const claim = `Status: done\nNotes: ${job.path}`;
  const answer = await job.stop(claim);
  assert.equal(answer.decision, "block");
  assert.match(answer.reason, /last run did not finish in session "main": stopped 1\/2/);
  assert.match(answer.reason, /Do not repeat the job/);
  assert.equal(await job.stop(claim), undefined);
  assert.match(await job.read(), /^## Report, not confirmed: The report says done/m);
});

test("checks each session by its own last run", async () => {
  const job = startJob();
  await job.finishRun("handover 1/2", { session: "one" });
  await job.finishRun(DONE, { session: "two" });
  const claim = `**Status:** done\nNotes: ${job.path}`;
  assert.match((await job.stop(claim)).reason, /"one": handover 1\/2/);
  await job.finishRun(DONE, { session: "one" });
  assert.equal(await job.stop(claim), undefined);
});

test("sees a browser that stopped among several", async () => {
  const job = startJob();
  await job.finishRun("chrome: done 2/2\nedge: stopped 1/2", { browsers: ["chrome", "edge"] });
  assert.match((await job.stop(`Status: done\nNotes: ${job.path}`)).reason, /stopped 1\/2/);
});

test("asks for the notes, the status and proof of work", async () => {
  const silent = startJob();
  assert.match((await silent.stop("Status: done")).reason, /no `run` was made/);
  const forgetful = startJob();
  await forgetful.finishRun(DONE);
  const { reason } = await forgetful.stop("All good.");
  assert.match(reason, /no line "Status: done"/);
  assert.ok(reason.includes(forgetful.path));
});

test("checks a report that Claude Code hands back in auto mode, and only there", async () => {
  const job = startJob();
  await job.failRun(STOPPED);
  const answer = await job.handBack(`Status: done\nNotes: ${job.path}`);
  assert.equal(answer.hookSpecificOutput.permissionDecision, "deny");
  assert.equal(await job.handBack(`Status: stopped\nNotes: ${job.path}`), undefined);
  assert.equal(await job.stop("Report delivered."), undefined);
});

test("checks again after the main model sent the runner further work", async () => {
  const job = startJob();
  await job.finishRun(DONE);
  await job.stop(`Status: done\nNotes: ${job.path}`);
  await job.failRun(STOPPED);
  assert.equal((await job.stop(`Status: done\nNotes: ${job.path}`)).decision, "block");
});

test("installs the agent with the path of this Tekmil and leaves a changed one alone", async () => {
  const path = join(home, ".claude", "agents", "tekmil-runner.md");
  assert.match(await runBin("agent"), /^Added /);
  const agent = await readFile(path, "utf8");
  assert.match(agent, /^model: haiku$/m);
  assert.match(agent, /^background: true$/m);
  assert.ok(agent.includes(`args: [${JSON.stringify(BIN.replaceAll("\\", "/"))}, note]`));
  assert.ok(!agent.includes("TEKMIL_BIN"));
  assert.match(await runBin("agent"), /^Already up to date/);
  await writeFile(path, agent.replace("model: haiku", "model: sonnet"));
  assert.match(await runBin("agent"), /left as it is/);
  assert.match(await readFile(path, "utf8"), /^model: sonnet$/m);
});
