import * as z from "zod";
import { NAMED_KEYS } from "../browser/keyboard.js";
import type { RunRegistry } from "../timeline/run-registry.js";
import type { SessionProvider } from "./session-provider.js";
import { stepListSchema, type Step } from "../tasks/steps.js";

const receivedSteps = z.array(z.looseObject({})).pipe(stepListSchema);

export type TimelineTool = {
  name: string;
  inputSchema: z.ZodObject;
  handle: (input: unknown) => Promise<{ content: []; structuredContent: Record<string, unknown> }>;
};

export const TIMELINE_TOOL_NAMES = { progress: "run_progress", control: "run_control", frame: "live_frame", input: "live_input", rerun: "run_again", picture: "step_picture" };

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
  z.strictObject({ key: z.enum(NAMED_KEYS) }),
  z.strictObject({ back: z.literal(true) }),
]);

function defineTool<S extends z.ZodObject>(name: string, inputSchema: S, respond: (input: z.output<S>) => object | Promise<object>): TimelineTool {
  return {
    name,
    inputSchema,
    handle: async (input) => ({ content: [], structuredContent: { ...(await respond(inputSchema.parse(input))) } }),
  };
}

export function createTimelineTools(runs: RunRegistry, sessions: SessionProvider, rerun: (steps: Step[]) => void): TimelineTool[] {
  const findWatched = (steps?: Step[]) => (steps && runs.findRun(steps)) ?? runs.latest;
  return [
    defineTool(TIMELINE_TOOL_NAMES.progress, z.object({ steps: receivedSteps }), ({ steps }) => {
      const run = runs.find(steps);
      run?.noteViewer();
      return { progress: run?.progress };
    }),
    defineTool(TIMELINE_TOOL_NAMES.control, z.object({ steps: receivedSteps, command: commandSchema }), ({ steps, command }) => {
      const run = runs.find(steps);
      run?.apply(command);
      return { progress: run?.progress };
    }),
    defineTool(TIMELINE_TOOL_NAMES.rerun, z.object({ steps: receivedSteps }), ({ steps }) => {
      rerun(steps);
      return {};
    }),
    defineTool(TIMELINE_TOOL_NAMES.picture, z.object({ steps: receivedSteps, step: stepIndex }), ({ steps, step }) => ({ picture: runs.find(steps)?.evidence?.pictureOf(step) })),
    defineTool(TIMELINE_TOOL_NAMES.frame, z.object({ steps: receivedSteps.optional() }), async ({ steps }) => ({ frame: await sessions.current(findWatched(steps)?.session)?.remote.capture() })),
    defineTool(TIMELINE_TOOL_NAMES.input, z.object({ input: remoteInputSchema, steps: receivedSteps.optional() }), async ({ input, steps }) => {
      const watched = findWatched(steps);
      runs.noteIntervention(!("scroll" in input), watched);
      await sessions.current(watched?.session)?.remote.apply(input);
      return {};
    }),
  ];
}
