import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { settingsSchema } from "../src/config/settings.js";
import { permissionFor } from "../src/tasks/job-permissions.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));

let site: FixtureSite;
let directory: string;
let configuration: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-saved-"));
  configuration = join(directory, "config.json");
  site = await startFixtureSite();
  await writeFile(configuration, JSON.stringify({
    jobs: { directory: join(directory, "jobs"), permissions: { onayli: "ask", yasak: "never" } },
    data: { directory: join(directory, "data") },
  }));
});
after(async () => {
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

function runCli(input: string[], onOutput?: (output: string) => void): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const child = execFile(process.execPath, [CLI, ...input], { cwd: directory, env: { ...process.env, TEKMIL_CONFIG: configuration } }, (error, stdout, stderr) => {
      resolve({ code: Number(error?.code ?? 0), output: stdout + stderr });
    });
    child.stdout!.on("data", (part) => onOutput?.(String(part)));
    child.stdin!.end();
  });
}

const readJob = [{ goto: "{{Adres}}" }, { read: { name: "baslik", selector: "h1" } }];

test("saves a job once and repeats it without AI for every row of a file", async () => {
  const mcp = await connectMcpClient(configuration);
  try {
    const inputs = { Adres: `${site.url}/confirmation` };
    const { text } = await mcp.call("run", { steps: readJob, inputs, saveAs: "baslik" });
    assert.match(text, /^done 2\/2/, text);
    assert.match(text, /repeat it without AI: node ".*cli\.js" "baslik" --input "Adres=…", or --from rows\.csv/, text);
    for (const name of ["onayli", "yasak"]) await mcp.call("run", { steps: readJob, inputs, saveAs: name });
  } finally {
    await mcp.close();
  }
  await writeFile(join(directory, "adresler.csv"), `Sıra,Adres\n1,${site.url}/confirmation\n2,${site.url}/yok-boyle-sayfa\n`);
  const { output } = await runCli(["baslik", "--from", "adresler.csv"]);
  assert.match(output, /^PASS baslik row 1 2\/2$/m, output);
  const path = /^results (.*\.csv)$/m.exec(output)![1];
  const results = await readFile(path, "utf8");
  assert.match(results, /Sıra,Adres,baslik,tekmil row,tekmil result/, results);
  assert.equal(results.trim().split(/\r?\n/).length, 3);
});

test("shows what a job read and lists the jobs with what they need", async () => {
  const { code, output } = await runCli(["baslik", "--input", `Adres=${site.url}/confirmation`]);
  assert.equal(code, 0, output);
  assert.match(output, /^PASS baslik 2\/2\r?\n  baslik: \S/m, output);
  const { output: list } = await runCli(["--list"]);
  assert.match(list, /^baslik \(inputs: Adres\)$/m);
  assert.match(list, /^yasak \(inputs: Adres\) \[never\]$/m);
  assert.match((await runCli(["baslik", "--from", "adresler.csv", "--input", "Adres=x"])).output, /has no \{\{name\}\} place/);
});

test("knows a job by name whatever its letters look like", () => {
  const { jobs } = settingsSchema.parse({ jobs: { defaultPermission: "ask", permissions: { Fatura: "never" } } });
  assert.equal(permissionFor("fatura", jobs), "never");
  assert.equal(permissionFor("baska", jobs), "ask");
});

test("runs a job only as far as the user allows it", async () => {
  const adres = `Adres=${site.url}/confirmation`;
  assert.match((await runCli(["yasak", "--input", adres])).output, /does not allow the job "yasak"/);
  const refused = await runCli(["onayli", "--input", adres]);
  assert.equal(refused.code, 2);
  assert.match(refused.output, /was not approved/);
  const mcp = await connectMcpClient(configuration);
  try {
    const instructions = mcp.client.getInstructions()!;
    assert.match(instructions, /"baslik" \(`inputs`: Adres\)/);
    assert.doesNotMatch(instructions, /yasak/);
    const inputs = { Adres: `${site.url}/confirmation` };
    const forbidden = await mcp.call("run", { saved: "yasak", inputs });
    assert.ok(forbidden.failed);
    assert.match(forbidden.text, /does not allow/);
    const address = (await mcp.call("watch")).text;
    const approved = await Promise.all([mcp.call("run", { saved: "onayli", inputs }), answerWhenAsked(address, "answer")]);
    assert.match(approved[0].text, /^done 3\/3/, approved[0].text);
    const stopped = await Promise.all([mcp.call("run", { saved: "onayli", inputs }), answerWhenAsked(address, "stop")]);
    assert.match(stopped[0].text, /"stopped":true/, stopped[0].text);
  } finally {
    await mcp.close();
  }
});

test("opens the live view for the command and takes the approval there", async () => {
  let answering: Promise<void> | undefined;
  const { code, output } = await runCli(["onayli", "--input", `Adres=${site.url}/confirmation`, "--watch"], (part) => {
    const address = /Live view: (\S+)/.exec(part)?.[1];
    if (address) answering ??= answerWhenAsked(address, "answer");
  });
  await answering;
  assert.equal(code, 0, output);
  assert.match(output, /^PASS onayli 3\/3$/m, output);
});

async function answerWhenAsked(address: string, action: "answer" | "stop"): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { steps, result } = await (await fetch(`${address}run`)).json() as { steps?: object[]; result?: object };
    if (steps && !result) {
      const command = action === "answer" ? { action, text: "" } : { action };
      const progress = await callView(address, "run_progress", { steps });
      if (JSON.stringify(progress).includes('"asking"')) {
        await callView(address, "run_control", { steps, command });
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Nobody asked");
}

const callView = async (address: string, name: string, input: object): Promise<object> =>
  (await fetch(`${address}call`, { method: "POST", body: JSON.stringify({ name, arguments: input }) })).json() as Promise<object>;
