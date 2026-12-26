import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { poll } from "../src/shared/time.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

let site: FixtureSite;
let mcp: Awaited<ReturnType<typeof connectMcpClient>>;
let browser: Browser;
let viewer: Session;
let address: string;

before(async () => {
  [site, mcp, browser] = await Promise.all([startFixtureSite(), connectMcpClient(), Browser.launch(settingsSchema.parse({}))]);
  address = (await mcp.call("watch")).text;
  viewer = await browser.openSession();
  await viewer.navigate(address);
});
after(async () => {
  await Promise.all([mcp?.close(), browser?.close()]);
  site?.close();
});

async function inView<T>(expression: string): Promise<T> {
  const value = `(() => { const view = document.querySelector("iframe").contentDocument; return ${expression}; })()`;
  return viewer["evaluate"](value);
}

async function waitInView(condition: string): Promise<void> {
  const isMet = await poll(() => inView<boolean>(`Boolean(${condition})`), { until: Boolean, timeoutMs: 15_000, intervalMs: 50 });
  assert.ok(isMet, condition);
}

test("keeps the live view behind a secret address", async () => {
  const { origin } = new URL(address);
  assert.equal((await fetch(`${origin}/`)).status, 404);
  assert.equal((await fetch(`${origin}/run`)).status, 404);
  assert.equal((await fetch(`${address}call`, { method: "POST", body: '{"name":"run","arguments":{}}' })).status, 400);
});

test("shows the browser by itself, takes an answer and follows the next run", async () => {
  const run = mcp.call("run", { steps: [{ goto: `${site.url}/remote` }, { ask: { question: "Devam mı?", name: "reply" } }] });
  await waitInView(`view.body.className === "asking"`);
  await waitInView(`view.getElementById("screen").naturalWidth > 0`);
  await inView(`(view.getElementById("answer").value = "evet", view.getElementById("resume").click())`);
  const { text } = await run;
  assert.match(text, /^done 2\/2\nuser {"answers":{"reply":"evet"}}/);
  await waitInView(`view.body.className === "done"`);
  await waitInView(`!view.getElementById("usage").hidden && /daha az/.test(view.getElementById("saving").textContent)`);
  assert.doesNotMatch(text, /stepByStep|token/i);
  const isEstimateVisible = `view.defaultView.getComputedStyle(view.getElementById("usage-details")).visibility === "visible"`;
  assert.equal(await inView(isEstimateVisible), false);
  await inView(`view.querySelector('[aria-describedby="usage-details"]').click()`);
  await waitInView(isEstimateVisible);

  const next = mcp.call("run", { steps: [{ wait: { text: "asla gelmez", timeoutMs: 20_000 } }] });
  await waitInView(`view.body.className === "running" && view.querySelectorAll("li").length === 1`);
  await inView(`view.querySelector("#speed button:nth-of-type(4)").click()`);
  await waitInView(`view.querySelector('#speed [aria-pressed="true"]').textContent === "5x"`);
  await inView(`view.getElementById("pause").click()`);
  await waitInView(`view.body.className === "paused" && !view.getElementById("status-hint").hidden`);
  await inView(`view.getElementById("resume").click()`);
  await waitInView(`view.body.className === "running" && view.getElementById("stop").hidden`);
  await inView(`view.getElementById("pause").click()`);
  await waitInView(`!view.getElementById("stop").hidden`);
  await inView(`view.getElementById("stop").click()`);
  assert.match((await next).text, /^stopped 0\/1\nuser {"stopped":true}/);
  await waitInView(`view.body.className === "failed" && view.querySelector(".reason").textContent === "İşi sen bitirdin"`);

  const third = mcp.call("run", { steps: [{ wait: { text: "asla gelmez", timeoutMs: 3_000 } }] });
  await waitInView(`view.body.className === "running" && view.querySelector('#speed [aria-pressed="true"]').textContent === "5x"`);
  await third;
});

test("shows no percentage when no step has completed", async () => {
  const { text } = await mcp.call("run", { steps: [{ click: { button: "Olmayan düğme" } }] });
  assert.match(text, /^stopped 0\/1/);
  await waitInView(`view.body.className === "failed" && view.getElementById("saving").textContent === "Henüz tamamlanan adım yok"`);
});

test("follows a failed run into its retry", async () => {
  const failed = await mcp.call("run", { steps: [{ goto: `${site.url}/remote` }, { wait: { text: "asla gelmez", timeoutMs: 100 } }] });
  assert.match(failed.text, /^stopped 1\/2/);
  await waitInView(`view.body.className === "failed" && view.querySelector("li.failed .reason").textContent !== ""`);
  const retried = await mcp.call("run", { steps: [{ click: { button: "Say" } }, { wait: { text: "tık 1" } }] });
  assert.match(retried.text, /^done 2\/2/);
  await waitInView(`view.body.className === "done" && /çalıştırmanın toplamı/.test(view.getElementById("usage-details").textContent)`);
  assert.equal(await inView(`view.querySelectorAll("li.done").length`), 2);
});

test("reports the page after the user steps in, and the agent carries on from there", async () => {
  const run = mcp.client.callTool({ name: "run", arguments: { steps: [{ goto: `${site.url}/remote` }, { wait: { text: "asla gelmez", timeoutMs: 20_000 } }] } });
  await waitInView(`view.querySelectorAll("li.done").length === 1 && view.getElementById("screen").naturalWidth > 0`);
  await inView(`(() => { const box = view.getElementById("screen").getBoundingClientRect(); view.getElementById("screen").dispatchEvent(new view.defaultView.MouseEvent("click", { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 })); })()`);
  await waitInView(`view.body.className === "paused" && /yeni haline göre/.test(view.getElementById("status-hint").textContent)`);
  await inView(`view.getElementById("resume").click()`);
  const { content, isError } = await run;
  assert.equal(isError, false);
  assert.match((content as { text: string }[])[0].text, /^handover 1\/2\nuser {"operatedBrowser":true}/);
  await waitInView(`view.body.className === "handover" && !view.querySelector("li.failed")`);
  const rest = await mcp.call("run", { steps: [{ click: { button: "Say" } }], continues: true });
  assert.match(rest.text, /^done 1\/1/);
  await waitInView(`view.body.className === "done" && /2 çalıştırmanın/.test(view.getElementById("usage-details").textContent)`);
});
