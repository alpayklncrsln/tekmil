import type { Session } from "../../src/browser/session.js";
import { settingsSchema } from "../../src/config/settings.js";

const settings = settingsSchema.parse({ timing: { viewStableMs: 5, pollIntervalMs: 10 } });

export function createPlainSession(readView: () => string): Session {
  const answers: Record<string, () => unknown> = { snapshot: readView, openWindow: () => null, hasText: () => false };
  const nothing = () => {};
  return {
    settings,
    actedHosts: new Set<string>(),
    visitedHosts: new Set<string>(),
    reportedErrors: new Set<string>(),
    monitor: { takeNotes: () => [], answerNextDialog: nothing, addNote: nothing },
    errors: { beginRun: nothing, prepareStep: nothing, isAwaitingAnswer: () => false, takeErrors: async () => [] },
    log: { clear: nothing },
    sources: { forget: nothing },
    now: Date.now,
    enqueue: (job: () => unknown) => job(),
    runGuarded: (_guard: unknown, job: () => unknown) => job(),
    performOnce: (job: () => unknown) => job(),
    resetConditions: async () => {},
    navigate: async () => {},
    location: async () => ({ url: "https://example.com/", title: "Shop" }),
    callPage: async (method: string) => answers[method](),
    showsText: async () => false,
  } as unknown as Session;
}
