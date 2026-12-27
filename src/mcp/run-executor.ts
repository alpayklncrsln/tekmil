import type { BrowserSelection } from "../browser/browser-choice.js";
import type { Report } from "../tasks/report.js";
import type { RunControl } from "../tasks/run-control.js";
import { runTask } from "../tasks/task-runner.js";
import type { Run } from "../timeline/run-registry.js";
import type { SessionProvider } from "./session-provider.js";

function describeCrash(control: RunControl, error: Error): Report {
  control.finish();
  const { completed, progress, userActivity } = control;
  return { status: "stopped", progress: `${completed}/${progress.states.length}`, user: userActivity, reason: error.message, url: "", title: "" };
}

export function executeRun(sessions: SessionProvider, { steps, control, session: name }: Run, includeView?: boolean, browserName?: BrowserSelection, continues?: boolean): Promise<Report> {
  return sessions.get(name, browserName)
    .then((session) => runTask(session, steps, includeView, control, continues))
    .catch((error: Error) => describeCrash(control, error));
}
