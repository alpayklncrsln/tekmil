import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { connectMcpClient } from "./support/mcp-client.js";
import { startPageServer } from "./support/page-server.js";

const form = (field: string, button: string, id = "gonder") => `<h1>Form</h1><form id="kayit" onsubmit="event.preventDefault();sonuc.textContent = 'gitti: ' + ad.value">
  <label>${field} <input id="ad" name="ad"></label><button id="${id}">${button}</button></form><button id="yardim">Yardım</button><p id="sonuc"></p>`;

let site: Awaited<ReturnType<typeof startPageServer>>;
let mcp: Awaited<ReturnType<typeof connectMcpClient>>;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-repair-"));
  site = await startPageServer({});
  await writeFile(join(directory, "config.json"), JSON.stringify({ jobs: { directory: join(directory, "jobs") }, timing: { elementTimeoutMs: 3_000 } }));
  mcp = await connectMcpClient(join(directory, "config.json"));
});
beforeEach(async () => {
  site.pages["/"] = form("Ad", "Gönder");
  const steps = [{ goto: `${site.url}/` }, { fill: { Ad: "Ayşe" } }, { click: { button: "Gönder" } }, { read: { name: "sonuc", selector: "#sonuc" } }];
  const { text } = await mcp.call("run", { steps, saveAs: "form" });
  assert.match(text, /^done 4\/4/, text);
});
after(async () => {
  await mcp?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const readJob = () => readFile(join(directory, "jobs", "form.json"), "utf8");

test("finds a renamed button and field by their identity and mends the job", async () => {
  site.pages["/"] = form("Adınız", "Yolla");
  const { text } = await mcp.call("run", { saved: "form" });
  assert.match(text, /^done 4\/4/, text);
  assert.match(text, /gitti: Ayşe/);
  assert.match(text, /saved job "form" repaired: step 3 now uses \{"button":"Yolla"\} instead of \{"button":"Gönder"\}/, text);
  assert.match(await readJob(), /"Adınız": "Ayşe"[\s\S]*"button": "Yolla"/);
  const again = await mcp.call("run", { saved: "form" });
  assert.match(again.text, /^done 4\/4/);
  assert.doesNotMatch(again.text, /repaired/);
});

test("stops instead of guessing when the identity is gone, and leaves the job as it was", async () => {
  const before = await readJob();
  site.pages["/"] = form("Ad", "Yolla", "baska");
  const { text, failed } = await mcp.call("run", { saved: "form" });
  assert.ok(failed);
  assert.match(text, /Gönder.*not found/);
  assert.equal(await readJob(), before);
});

test("does not press a button whose new name means something else", async () => {
  site.pages["/"] = form("Ad", "Hesabı sil");
  const { text, failed } = await mcp.call("run", { saved: "form" });
  assert.ok(failed, text);
  assert.doesNotMatch(text, /gitti/);
});

test("tells when saving replaces an earlier job", async () => {
  const { text } = await mcp.call("run", { steps: [{ goto: `${site.url}/` }], saveAs: "form" });
  assert.match(text, /replaced the earlier job "form"/);
});
