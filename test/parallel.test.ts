import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

let site: FixtureSite;
let mcp: Awaited<ReturnType<typeof connectMcpClient>>;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-parallel-"));
  const settingsPath = join(directory, "config.json");
  await writeFile(settingsPath, JSON.stringify({ parallel: { maxSessions: 3 } }));
  [site, mcp] = await Promise.all([startFixtureSite(), connectMcpClient(settingsPath)]);
});
after(async () => {
  await mcp?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const run = (session: string | undefined, steps: object[]) => mcp.call("run", { steps, ...(session && { session }) });

test("runs independent jobs at the same time with separate storage", async () => {
  const waitAWhile = { wait: { text: "asla gelmez", timeoutMs: 8_000 } };
  const slow = run("yavaş", [{ goto: `${site.url}/storage` }, waitAWhile]).then(() => Date.now());
  const quick = run("hızlı", [{ goto: `${site.url}/storage` }, { click: { button: "Kaydet" } }, { wait: { text: "cookie: who=me" } }]);
  assert.match((await quick).text, /^done 3\/3/);
  const quickEndedAt = Date.now();
  assert.ok(await slow > quickEndedAt);
  assert.match((await mcp.call("look", { session: "yavaş" })).text, /cookie: none, storage: none/);
  assert.match((await mcp.call("look", { session: "hızlı" })).text, /cookie: who=me, storage: me/);
});

test("limits the number of sessions", async () => {
  assert.match((await run(undefined, [{ goto: `${site.url}/confirmation` }])).text, /^done/);
  assert.match((await run("fazla", [{ goto: `${site.url}/confirmation` }])).text, /At most 3 sessions can be open/);
  const last = await mcp.call("run", { steps: [{ goto: `${site.url}/confirmation` }], session: "hızlı", endSession: true });
  assert.match(last.text, /^done/);
  assert.match((await run("fazla", [{ goto: `${site.url}/confirmation` }])).text, /^done/);
});
