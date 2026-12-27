import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { startBrokenSite } from "./support/broken-site.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient, exampleSettingsPath } from "./support/mcp-client.js";

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));

let site: FixtureSite;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-cli-"));
  site = await startFixtureSite();
});
after(async () => {
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const runCli = (...input: string[]) => runCliWith(exampleSettingsPath, ...input);

function runCliWith(settingsPath: string, ...input: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...input], { cwd: directory, env: { ...process.env, TEKMIL_CONFIG: settingsPath } }, (error, stdout, stderr) => {
      resolve({ code: Number(error?.code ?? 0), output: stdout + stderr });
    });
  });
}

const writeJob = (name: string, steps: object[]) => writeFile(join(directory, `${name}.json`), JSON.stringify(steps));

test("runs job files and writes reports for people and for CI", async () => {
  await writeJob("gecen", [{ goto: `${site.url}/confirmation` }, { wait: { text: "Sipariş alındı" } }]);
  await writeJob("kalan", [{ goto: `${site.url}/confirmation` }, { wait: { text: "<b>yok</b>", timeoutMs: 100 } }]);
  const { code, output } = await runCli("gecen.json", "kalan.json", "--html", "rapor.html", "--junit", "rapor.xml");
  assert.equal(code, 1, output);
  assert.match(output, /^PASS gecen 2\/2$/m);
  assert.match(output, /^FAIL kalan 1\/2 - Step 2: Waited 100 ms/m);
  const xml = await readFile(join(directory, "rapor.xml"), "utf8");
  assert.match(xml, /tests="2" failures="1"/);
  assert.match(xml, /<testcase classname="tekmil" name="kalan"[^>]*><failure message="Step 2/);
  const html = await readFile(join(directory, "rapor.html"), "utf8");
  assert.match(html, /1 geçti, 1 kaldı/);
  assert.match(html, /data:image\/png;base64,/);
  assert.ok(!html.includes("<b>yok</b>"));
});

test("marks a job that only passes on a retry as flaky", async () => {
  const broken = await startBrokenSite();
  try {
    await writeJob("kararsiz", [{ goto: `${broken.url}/flaky` }, { wait: { text: "ikinci", timeoutMs: 100 } }]);
    const { code, output } = await runCli("kararsiz.json", "--retries", "2");
    assert.equal(code, 0, output);
    assert.match(output, /PASS kararsiz \(flaky, passed on retry 1\)/);
  } finally {
    broken.close();
  }
});

test("explains unusable input without starting a browser", async () => {
  await writeJob("bozuk", [{ clik: {} }]);
  assert.equal((await runCli("bozuk.json")).code, 2);
  const { code, output } = await runCli();
  assert.equal(code, 2);
  assert.match(output, /Usage: tekmil/);
});

test("writes the same report when the agent asks for it", async () => {
  const settingsPath = join(directory, "config.json");
  await writeFile(settingsPath, JSON.stringify({ reports: { directory } }));
  const mcp = await connectMcpClient(settingsPath);
  try {
    const { text } = await mcp.call("run", { steps: [{ goto: `${site.url}/confirmation` }], reportAs: "ajan" });
    assert.match(text, /\nreport .*ajan\.html$/);
    assert.match(await readFile(join(directory, "ajan.html"), "utf8"), /1 geçti, 0 kaldı/);
  } finally {
    await mcp.close();
  }
});

test("watches a list and speaks up only when something changes", async () => {
  const settingsPath = join(directory, "watch-config.json");
  await writeFile(settingsPath, JSON.stringify({ data: { directory: join(directory, "watched") } }));
  const prices = ["10 TL", "10 TL", "12 TL", "12 TL"];
  let visits = 0;
  const shop = createServer(({ url }, response) => {
    const price = prices[Math.min(visits, prices.length - 1)];
    if (url === "/") visits++;
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<table><tr><th>Ad</th><th>Fiyat</th></tr><tr><td>Defter</td><td>${price}</td></tr></table>`);
  });
  await new Promise<void>((resolve) => shop.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${(shop.address() as AddressInfo).port}/`;
    await writeJob("fiyat", [{ goto: url }, { collect: { name: "fiyat", key: "Ad" } }]);
    await writeFile(join(directory, "yaz.mjs"), 'import { appendFileSync } from "node:fs"; let text = ""; for await (const part of process.stdin) text += part; appendFileSync("haber.txt", `${text}---`);');
    const { code, output } = await runCliWith(settingsPath, "fiyat.json", "--every", "0", "--times", "4", "--then", "node yaz.mjs");
    assert.equal(code, 0, output);
    const messages = (await readFile(join(directory, "haber.txt"), "utf8")).split("---").filter(Boolean);
    assert.equal(messages.length, 1, output);
    assert.match(messages[0], /0 added, 0 removed, 1 changed/);
    assert.match(messages[0], /12 TL/);
  } finally {
    shop.close();
  }
  assert.match((await runCli("gecen.json", "--every", "1")).output, /needs a job with a `collect` step/);
});
