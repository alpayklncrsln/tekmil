import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const PACKAGE = process.env.TEKMIL_PACKAGE || "https://github.com/alpayklncrsln/tekmil/releases/latest/download/tekmil.tgz";
const SERVER_NAME = "tekmil";

type Outcome = { code: number; output: string };

function run(command: string, input: string[], isShellCommand = false): Promise<Outcome> {
  return new Promise((resolve) => {
    const [program, parameters] = isShellCommand ? [[command, ...input.map((part) => JSON.stringify(part))].join(" "), []] : [command, input];
    const child = spawn(program, parameters, { shell: isShellCommand, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (part) => { output += part; });
    child.once("error", ({ message }) => resolve({ code: 1, output: message }));
    child.once("close", (code) => resolve({ code: code ?? 1, output: output.trim() }));
  });
}

async function install(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  const input = ["install", "--prefix", directory, "--no-audit", "--no-fund", "--omit=dev", PACKAGE];
  const { npm_execpath: npm } = process.env;
  const { code, output } = npm?.endsWith(".js") ? await run(process.execPath, [npm, ...input]) : await run("npm", input, true);
  if (code) throw new Error(`Tekmil could not be installed:\n${output}`);
}

const describeConfiguration = (main: string) => JSON.stringify({ mcpServers: { [SERVER_NAME]: { command: "node", args: [main] } } }, null, 2);

async function register(main: string): Promise<string> {
  if ((await run("claude", ["--version"], true)).code) return "Claude Code was not found.";
  if (!(await run("claude", ["mcp", "get", SERVER_NAME], true)).code) return `Claude Code already has a server named "${SERVER_NAME}"; it was left as it is.`;
  const { code, output } = await run("claude", ["mcp", "add", "--scope", "user", SERVER_NAME, "--", "node", main], true);
  return code ? `Claude Code did not accept it: ${output}` : "Added to Claude Code. Restart it, then ask for a web job in plain words.";
}

export async function setUp(): Promise<void> {
  const directory = join(homedir(), ".tekmil", "app");
  console.log(`Installing Tekmil into ${directory} …`);
  try {
    await install(directory);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
    return;
  }
  const sources = join(directory, "node_modules", SERVER_NAME, "dist", "src");
  const main = join(sources, "main.js").replaceAll("\\", "/");
  const bin = join(sources, "bin.js").replaceAll("\\", "/");
  const { code, output } = await run(process.execPath, [bin, "extension"]);
  if (code) console.error(output);
  console.log(await register(main));
  console.log(`To let Claude Code hand browser steps to a cheaper model, run: node "${bin}" agent`);
  console.log(`For another AI tool, add this to its MCP settings:\n${describeConfiguration(main)}\nRun the same command again to update.`);
}
