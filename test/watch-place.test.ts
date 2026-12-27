import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { poll, sleep } from "../src/shared/time.js";
import type { RunProgress } from "../src/tasks/run-control.js";
import type { Step } from "../src/tasks/steps.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";
import { UserBrowser } from "./support/user-browser.js";

const HAND_BACK_MS = 600;
const CLICK = ["mousePressed", "mouseReleased"].map((type) => ({ method: "dispatchMouseEvent", params: { type, x: 5, y: 5, button: "left", clickCount: 1 } }));
const SCROLL = [{ method: "dispatchMouseEvent", params: { type: "mouseWheel", x: 5, y: 5, deltaX: 0, deltaY: 50 } }];
const COPY = [{ method: "dispatchKeyEvent", params: { type: "rawKeyDown", key: "c", code: "KeyC", windowsVirtualKeyCode: 67, modifiers: 2 } }];

let site: FixtureSite;
let user: UserBrowser;
let directory: string;

before(async () => {
  [site, user, directory] = await Promise.all([startFixtureSite(), UserBrowser.start(), mkdtemp(join(tmpdir(), "tekmil-place-"))]);
});
after(async () => {
  await user?.dispose();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

async function startMcp(browser: object = {}) {
  const path = join(directory, `${Math.random()}.json`);
  await writeFile(path, JSON.stringify({ browser: { connect: user.portAddress, ...browser }, control: { handBackMs: HAND_BACK_MS } }));
  return connectMcpClient(path);
}

const findTab = async () => (await user.listTabs()).find(({ url }) => url.endsWith("/remote"))!.targetId;
const isInFront = (targetId: string) => user.evaluate(targetId, "document.visibilityState");

async function runWhile(steps: Step[], events: Parameters<UserBrowser["input"]>[1]): Promise<string> {
  const mcp = await startMcp();
  try {
    const allSteps = [{ goto: `${site.url}/remote` }, ...steps];
    const run = mcp.call("run", { steps: allSteps });
    const isPageOpen = async () => {
      const { structuredContent } = await mcp.client.callTool({ name: "run_progress", arguments: { steps: allSteps } });
      return (structuredContent as { progress?: RunProgress }).progress?.states[0] === "done";
    };
    assert.ok(await poll(isPageOpen, { until: Boolean, timeoutMs: 15_000, intervalMs: 50 }));
    await user.input(await findTab(), events);
    return (await run).text;
  } finally {
    await mcp.close();
  }
}

test("tells the agent to ask where the user wants to follow, unless the settings say it", async () => {
  const [asking, fixed] = await Promise.all([startMcp(), startMcp({ watchIn: "both" })]);
  try {
    assert.match(asking.client.getInstructions()!, /ask the user where they want to follow/);
    assert.doesNotMatch(fixed.client.getInstructions()!, /ask the user where/);
    assert.match(fixed.client.getInstructions()!, /in a browser window and in the pane/);
    assert.equal(asking.client.getServerVersion()!.icons!.length, 1);
  } finally {
    await Promise.all([asking.close(), fixed.close()]);
  }
});

test("brings the working tab to the front when the user chooses the browser", async () => {
  const mcp = await startMcp({ watchIn: "panel" });
  try {
    await mcp.call("run", { steps: [{ goto: `${site.url}/remote` }] });
    const other = await user.openTab(`${site.url}/profile-mark`);
    const targetId = await findTab();
    const address = (await mcp.call("watch", { where: "both" })).text;
    assert.match(address, /^http:\/\/127\.0\.0\.1:\d+\/\w+\/$/);
    assert.equal(await isInFront(targetId), "visible");
    assert.equal((await mcp.call("look")).failed, false);
    await user.closeTab(other);
  } finally {
    await mcp.close();
  }
});

test("shows a hidden browser at the stage it is in, without stopping the run", async () => {
  const path = join(directory, "hidden.json");
  await writeFile(path, JSON.stringify({ browser: { watchIn: "panel" } }));
  const mcp = await connectMcpClient(path);
  try {
    const address = (await mcp.call("watch")).text;
    const describe = async () => (await fetch(`${address}run`)).json() as Promise<{ canShow?: boolean; id?: number }>;
    assert.equal((await describe()).canShow, undefined);
    const run = mcp.call("run", { steps: [{ goto: `${site.url}/remote` }, { click: { button: "Say" } }, { wait: { stableMs: 2_500 } }, { click: { button: "Say" } }, { read: { name: "clicks", selector: "#clicks" } }] });
    for (let tries = 0; !(await describe()).canShow && tries < 200; tries++) await sleep(50);
    await sleep(800);
    assert.equal((await fetch(`${address}show`, { method: "POST" })).status, 200);
    const { text } = await run;
    assert.match(text, /^done 5\/5/);
    assert.match(text, /tık 2/);
    assert.doesNotMatch(text, /operatedBrowser/);
  } finally {
    await mcp.close();
  }
});

test("hands back to the agent after the user clicks in the tab itself", async () => {
  const text = await runWhile([{ wait: { text: "asla gelmez", timeoutMs: 8_000 } }], CLICK);
  assert.match(text, /^handover 1\/2/);
  assert.match(text, /operatedBrowser/);
});

test("goes on by itself after the user only scrolls or copies in the tab", async () => {
  for (const events of [SCROLL, COPY]) assert.match(await runWhile([{ click: { button: "Beklet" } }, { click: { button: "Geciken" } }], events), /^done 3\/3/);
});

test("never takes its own input for the user's", async () => {
  const mcp = await startMcp();
  try {
    const { text } = await mcp.call("run", { steps: [
      { goto: `${site.url}/remote` },
      ...Array.from({ length: 15 }, () => ({ click: { button: "Say" } })),
      { type: { field: "Alan", text: "yavaş yazılan", slowly: true } },
      { press: "Tab" },
      { read: { name: "clicks", selector: "#clicks" } },
    ] });
    assert.match(text, /^done 19\/19/);
    assert.match(text, /15/);
    assert.doesNotMatch(text, /operatedBrowser/);
  } finally {
    await mcp.close();
  }
});
