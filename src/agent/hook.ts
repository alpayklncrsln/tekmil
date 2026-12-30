import { text } from "node:stream/consumers";
import { findProblems } from "./report-check.js";
import { RunNotes, type RunInput } from "./run-notes.js";

type HookInput = { hook_event_name: string; session_id: string; agent_id?: string; tool_input?: Record<string, unknown>; tool_response?: unknown; error?: string; last_assistant_message?: string };

const CORRECTION = "Correct only the report and send it again. Do not repeat the job.";

function readText(response: unknown): string {
  if (typeof response === "string") return response;
  if (Array.isArray(response)) return response.map(readText).filter(Boolean).join("\n");
  if (typeof response !== "object" || response === null) return "";
  return "text" in response ? readText(response.text) : "content" in response ? readText(response.content) : "";
}

async function reviewReport(notes: RunNotes, report: string): Promise<string | undefined> {
  const progress = await notes.readProgress();
  if (progress.isReported) return undefined;
  const problems = findProblems(report, progress);
  if (problems.length && !progress.wasReturned) {
    await notes.addReturn(problems);
    return `${problems.join(" ")} ${CORRECTION}`;
  }
  await notes.addReport(report, problems);
  return undefined;
}

export async function answerHook(input: HookInput, directory?: string): Promise<object | undefined> {
  const { hook_event_name: hookEventName, session_id: session, agent_id: name = session, tool_input: request = {} } = input;
  const notes = new RunNotes(name, directory);
  switch (hookEventName) {
    case "PostToolUse":
    case "PostToolUseFailure": {
      const { isFirst } = await notes.addRun(request as RunInput, input.error ?? readText(input.tool_response));
      return isFirst ? { hookSpecificOutput: { hookEventName, additionalContext: `Notes of this job: ${notes.path}` } } : undefined;
    }
    case "PreToolUse": {
      const reason = await reviewReport(notes, String(request.message ?? ""));
      return reason ? { hookSpecificOutput: { hookEventName, permissionDecision: "deny", permissionDecisionReason: reason } } : undefined;
    }
    default: {
      const reason = await reviewReport(notes, input.last_assistant_message ?? "");
      return reason ? { decision: "block", reason } : undefined;
    }
  }
}

export async function answerClaudeCode(): Promise<void> {
  const answer = await answerHook(JSON.parse(await text(process.stdin)) as HookInput);
  if (answer) console.log(JSON.stringify(answer));
}
