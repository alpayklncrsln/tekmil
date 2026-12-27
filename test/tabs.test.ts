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

before(async () => {
  [site, mcp, browser] = await Promise.all([startFixtureSite(), connectMcpClient(), Browser.launch(settingsSchema.parse({}))]);
});
after(async () => {
  await Promise.all([mcp?.close(), browser?.close()]);
  site?.close();
});

async function hasCard(): Promise<boolean> {
  const { tools } = await mcp.client.listTools();
  return Boolean((tools.find(({ name }) => name === "run")!._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri);
}

async function waitFor(condition: string): Promise<void> {
  const expression = `(() => { const tabs = [...document.querySelectorAll("nav button")]; const selected = tabs.findIndex((tab) => tab.ariaSelected === "true"); const view = document.querySelector("iframe").contentDocument; return Boolean(${condition}); })()`;
  assert.ok(await poll(() => viewer["evaluate"](expression) as Promise<boolean>, { until: Boolean, timeoutMs: 15_000, intervalMs: 50 }), condition);
}

const clickTab = (index: number) => viewer["evaluate"](`document.querySelectorAll("nav button")[${index}].click()`);

test("shows a card in the chat only until the live view is open", async () => {
  assert.equal(await hasCard(), true);
  viewer = await browser.openSession();
  await viewer.navigate((await mcp.call("watch")).text);
  assert.ok(await poll(hasCard, { until: (shown) => !shown, timeoutMs: 5_000, intervalMs: 50 }) === false);
  const progress = await mcp.client.callTool({ name: "run_progress", arguments: { steps: [{ press: "Enter" }] } });
  assert.equal((progress.structuredContent as { isWatched?: boolean }).isWatched, true);
});

test("keeps every job in a tab of its own and moves between them", async () => {
  await mcp.call("run", { steps: [{ goto: `${site.url}/remote` }, { click: { button: "Say" } }] });
  await mcp.call("run", { steps: [{ click: { button: "Olmayan düğme" } }] });
  const host = new URL(site.url).host;
  await waitFor(`tabs.map((tab) => tab.textContent).join("|") === "1 · ${host}|2 · ${host}" && tabs[0].className === "done" && tabs[1].className === "stopped" && selected === 1`);
  await clickTab(0);
  await waitFor(`selected === 0 && view.body.className === "done" && view.querySelectorAll("li.done").length === 2 && view.getElementById("browser").hidden`);

  const third = mcp.call("run", { steps: [{ ask: { question: "Devam mı?", name: "reply" } }] });
  await waitFor(`tabs.length === 3 && tabs[2].className === "asking" && selected === 0`);
  await clickTab(2);
  await waitFor(`selected === 2 && view.body.className === "asking"`);
  await viewer["evaluate"](`(() => { const view = document.querySelector("iframe").contentDocument; view.getElementById("answer").value = "evet"; view.getElementById("resume").click(); })()`);
  assert.match((await third).text, /^done 1\/1/);

  await mcp.call("run", { steps: [{ press: "Tab" }] });
  await waitFor(`tabs.length === 4 && selected === 3`);
  await viewer["evaluate"](`document.querySelector("nav").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }))`);
  await waitFor(`selected === 2 && view.body.className === "done"`);
});
