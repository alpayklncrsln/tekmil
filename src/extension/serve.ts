import { fileURLToPath } from "node:url";
import { loadSettings } from "../config/settings.js";
import { ExtensionHub } from "./extension-hub.js";
import { JobDesk } from "./job-desk.js";
import { HOST_DIRECTORY, registerNativeHost } from "./native-host.js";

const IDLE_CHECK_MS = 30_000;
const IDLE_LIMIT_MS = 600_000;
const LENGTH_BYTES = 4;

function sendMessage(message: object): void {
  const content = Buffer.from(JSON.stringify(message));
  const length = Buffer.alloc(LENGTH_BYTES);
  length.writeUInt32LE(content.length);
  process.stdout.write(Buffer.concat([length, content]));
}

export async function serveBrowser(): Promise<void> {
  process.chdir(HOST_DIRECTORY);
  const desk = new JobDesk(await loadSettings());
  const hub = new ExtensionHub(desk);
  const isListening = await hub.listen();
  sendMessage({ isReady: true });
  if (!isListening) return;
  process.stdin.on("end", () => process.exit()).on("error", () => process.exit()).resume();
  setInterval(() => {
    if (!desk.isWorking && Date.now() - hub.usedAt > IDLE_LIMIT_MS) process.exit();
  }, IDLE_CHECK_MS);
}

export async function connectExtension(): Promise<void> {
  try {
    await registerNativeHost(fileURLToPath(new URL("../bin.js", import.meta.url)));
    console.log("Done. The Tekmil button in the browser now starts Tekmil by itself.");
  } catch (error) {
    console.error(`Tekmil could not be introduced to the browser: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
