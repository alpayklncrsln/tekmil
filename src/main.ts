import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadSettings } from "./config/settings.js";
import { SessionProvider } from "./mcp/session-provider.js";
import { createServer } from "./mcp/tool-controller.js";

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

await createServer(sessions, settings).connect(new StdioServerTransport());
