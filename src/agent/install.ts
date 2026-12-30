import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const FILE = "tekmil-runner.md";
const TEMPLATE = new URL(`../../../agents/${FILE}`, import.meta.url);
const BIN = fileURLToPath(new URL("../bin.js", import.meta.url));
const BIN_PLACE = "TEKMIL_BIN";

const isMissing = (error: NodeJS.ErrnoException) => error.code === "ENOENT";

export async function renderAgent(bin = BIN): Promise<string> {
  return (await readFile(TEMPLATE, "utf8")).replaceAll("\r\n", "\n").replaceAll(BIN_PLACE, () => JSON.stringify(bin.replaceAll("\\", "/")));
}

export async function installAgent(directory = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "agents")): Promise<string> {
  const path = join(directory, FILE);
  const agent = await renderAgent();
  const known = await readFile(path, "utf8").catch((error) => {
    if (isMissing(error)) return undefined;
    throw error;
  });
  if (known === agent) return `Already up to date: ${path}`;
  if (known !== undefined) return `${path} was changed or is from another version; it was left as it is. Delete it and run this again for the current one.`;
  await mkdir(directory, { recursive: true });
  await writeFile(path, agent);
  return `Added ${path}\nRestart Claude Code, then ask: "Do this with tekmil-runner: …"`;
}
