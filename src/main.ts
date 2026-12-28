import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadSettings } from "./config/settings.js";
import { ExtensionHub } from "./extension/extension-hub.js";
import { JobDesk } from "./extension/job-desk.js";
import { SessionProvider } from "./mcp/session-provider.js";
import { createServer } from "./mcp/tool-controller.js";
import { SavedJobs } from "./tasks/saved-jobs.js";
import { SavedLogins } from "./tasks/saved-logins.js";

const settings = await loadSettings();
const sessions = new SessionProvider(settings);
let shutdown: Promise<void> | undefined;

function stop(): void {
  shutdown ??= sessions.close().finally(() => process.exit(0));
}

process.stdin.once("end", stop);
process.stdin.once("close", stop);
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
process.once("uncaughtException", (error) => {
  console.error(error);
  shutdown ??= sessions.close().finally(() => process.exit(1));
});

if (settings.browser.connect === "extension" && settings.browser.name !== "firefox") void new ExtensionHub(new JobDesk(settings)).keepListening();

const [jobs, logins] = await Promise.all([new SavedJobs(settings.jobs).describe(), new SavedLogins(settings.logins.directory).list()]);
await createServer(sessions, settings, { jobs, logins }).connect(new StdioServerTransport());
