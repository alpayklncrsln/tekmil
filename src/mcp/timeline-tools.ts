import * as z from "zod";
import { REMOTE_KEYS } from "../browser/remote-control.js";
import type { RunRegistry } from "../timeline/run-registry.js";
import type { SessionProvider } from "./session-provider.js";
import { stepListSchema } from "./step-list.js";

export type TimelineTool = {
  name: string;
  inputSchema: z.ZodObject;
  handle: (input: unknown) => Promise<{ content: []; structuredContent: Record<string, unknown> }>;
};

export const TIMELINE_TOOL_NAMES = { progress: "run_progress", control: "run_control", frame: "live_frame", input: "live_input" };

const stepIndex = z.int().min(0);
const commandSchema = z.union([
  z.strictObject({ action: z.enum(["pause", "resume", "stop"]) }),
  z.strictObject({ action: z.literal("speed"), value: z.number().min(0.1).max(100) }),
  z.strictObject({ action: z.enum(["block", "allow"]), step: stepIndex }),
  z.strictObject({ action: z.literal("answer"), text: z.string() }),
]);

const fraction = z.number().min(0).max(1);
const remoteInputSchema = z.union([
  z.strictObject({ click: z.strictObject({ x: fraction, y: fraction }) }),
  z.strictObject({ scroll: z.strictObject({ x: fraction, y: fraction, deltaY: z.number() }) }),
  z.strictObject({ text: z.string().min(1) }),
  z.strictObject({ key: z.enum(REMOTE_KEYS) }),
  z.strictObject({ back: z.literal(true) }),
]);

function defineTool<S extends z.ZodObject>(name: string, inputSchema: S, respond: (input: z.output<S>) => object | Promise<object>): TimelineTool {
  return {
    name,
    inputSchema,
    handle: async (input) => ({ content: [], structuredContent: { ...(await respond(inputSchema.parse(input))) } }),
  };
}

export function createTimelineTools(runs: RunRegistry, sessions: SessionProvider): TimelineTool[] {
  return [
    defineTool(TIMELINE_TOOL_NAMES.progress, z.object({ steps: stepListSchema }), ({ steps }) => {
      const run = runs.find(steps);
      run?.noteViewer();
      return { progress: run?.progress };
    }),
    defineTool(TIMELINE_TOOL_NAMES.control, z.object({ steps: stepListSchema, command: commandSchema }), ({ steps, command }) => {
      const run = runs.find(steps);
      run?.apply(command);
      return { progress: run?.progress };
    }),
    defineTool(TIMELINE_TOOL_NAMES.frame, z.object({}), async () => ({ frame: await (await sessions.current())?.remote.capture() })),
    defineTool(TIMELINE_TOOL_NAMES.input, z.object({ input: remoteInputSchema }), async ({ input }) => {
      runs.noteIntervention(!("scroll" in input));
      await (await sessions.current())?.remote.apply(input);
      return {};
    }),
  ];
}
