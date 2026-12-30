import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../src/bin.js", import.meta.url));

let directory: string;

const read = (name: string) => readFile(join(directory, name), "utf8").catch(() => "");

function setUp(extra: NodeJS.ProcessEnv = {}): Promise<{ code: number; output: string }> {
  const home = join(directory, "ev klasörü");
  const env = { ...process.env, HOME: home, USERPROFILE: home, npm_execpath: join(directory, "npm.js"), TEKMIL_PACKAGE: "paket.tgz", FAKE_DIRECTORY: directory, PATH: `${join(directory, "bin")}${delimiter}${process.env.PATH}`, ...extra };
  return new Promise((resolve) => execFile(process.execPath, [BIN, "setup"], { env }, (error, stdout, stderr) => resolve({ code: error ? 1 : 0, output: stdout + stderr })));
}

const record = (name: string) => `require("node:fs").appendFileSync(require("node:path").join(process.env.FAKE_DIRECTORY, "${name}"), JSON.stringify(process.argv.slice(2)) + "\\n");`;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-setup-"));
  await mkdir(join(directory, "bin"));
  await writeFile(join(directory, "npm.js"), `${record("npm.log")} if (process.env.FAKE_FAILURE) { console.error("no network"); process.exit(1); }`);
  const claude = join(directory, "claude.js");
  await writeFile(claude, `${record("claude.log")} if (process.argv[3] === "get" && !process.env.FAKE_KNOWN) process.exit(1);`);
  await writeFile(join(directory, "bin", "claude.cmd"), `@"${process.execPath}" "${claude}" %*\r\n`);
  await writeFile(join(directory, "bin", "claude"), `#!/bin/sh\nexec "${process.execPath}" "${claude}" "$@"\n`);
  await chmod(join(directory, "bin", "claude"), 0o755);
});
beforeEach(() => Promise.all(["npm.log", "claude.log"].map((name) => rm(join(directory, name), { force: true }))));
after(() => rm(directory, { recursive: true, force: true }));

test("installs into the home folder and adds the server to Claude Code", async () => {
  const { code, output } = await setUp();
  assert.equal(code, 0, output);
  const app = join(directory, "ev klasörü", ".tekmil", "app");
  assert.deepEqual(JSON.parse(await read("npm.log")), ["install", "--prefix", app, "--no-audit", "--no-fund", "--omit=dev", "paket.tgz"]);
  const main = join(app, "node_modules", "tekmil", "dist", "src", "main.js").replaceAll("\\", "/");
  assert.deepEqual(JSON.parse((await read("claude.log")).trim().split("\n").at(-1)!), ["mcp", "add", "--scope", "user", "tekmil", "--", "node", main]);
  assert.match(output, /Added to Claude Code/);
  assert.ok(output.includes(main));
  assert.ok(output.includes(`node "${main.replace("main.js", "bin.js")}" agent`));
});

test("leaves a server that Claude Code already has as it is", async () => {
  const { code, output } = await setUp({ FAKE_KNOWN: "1" });
  assert.equal(code, 0, output);
  assert.match(output, /left as it is/);
  assert.doesNotMatch(await read("claude.log"), /"add"/);
});

test("says why the installation failed and adds nothing", async () => {
  const { code, output } = await setUp({ FAKE_FAILURE: "1" });
  assert.equal(code, 1);
  assert.match(output, /could not be installed:\s+no network/);
  assert.equal(await read("claude.log"), "");
});
