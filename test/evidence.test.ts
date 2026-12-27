import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { poll } from "../src/shared/time.js";
import type { StepPicture } from "../src/tasks/evidence.js";
import type { Step } from "../src/tasks/steps.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

let site: FixtureSite;
let directory: string;
let browser: Browser;

before(async () => {
  [site, directory, browser] = await Promise.all([startFixtureSite(), mkdtemp(join(tmpdir(), "tekmil-evidence-")), Browser.launch(settingsSchema.parse({}))]);
});
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

async function withPictures<T>(pictures: string, job: (mcp: Awaited<ReturnType<typeof connectMcpClient>>) => Promise<T>): Promise<T> {
  const path = join(directory, `${pictures}.json`);
  await writeFile(path, JSON.stringify({ timeline: { pictures } }));
  const mcp = await connectMcpClient(path);
  try {
    return await job(mcp);
  } finally {
    await mcp.close();
  }
}

const listSteps = (): Step[] => [
  { goto: `${site.url}/remote` },
  { click: { button: "Say" } },
  { type: { field: "Alan", text: "merhaba" } },
  { click: { button: "Olmayan düğme" } },
];

test("keeps a marked picture of every step and never sends one to the agent", async () => {
  await withPictures("always", async (mcp) => {
    const steps = listSteps();
    const result = await mcp.client.callTool({ name: "run", arguments: { steps } });
    const text = (result.content as { type: string; text: string }[]).map((part) => { assert.equal(part.type, "text"); return part.text; }).join("");
    assert.match(text, /^stopped 3\/4/);
    assert.ok(text.length < 1_500 && !JSON.stringify(result).includes("/9j/"), "a picture reached the agent");
    const pictures = await Promise.all(steps.map(async (_, step) => {
      const { structuredContent } = await mcp.client.callTool({ name: "step_picture", arguments: { steps, step } });
      return (structuredContent as { picture: StepPicture }).picture;
    }));
    assert.deepEqual(pictures.map(({ marks }) => marks.length), [0, 1, 1, 0]);
    pictures.forEach(({ image }) => assert.equal(Buffer.from(image, "base64").subarray(0, 2).toString("hex"), "ffd8"));
    pictures.flatMap(({ marks }) => marks).forEach(({ x, y, width, height }) => assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1 && y + height <= 1));
  });
});

test("takes pictures only after the user asks, in the panel or in the chat, at no cost to the agent", async () => {
  await withPictures("asked", async (mcp) => {
    const steps = listSteps().slice(0, 3);
    const names = (await mcp.client.listTools()).tools.map(({ name }) => name);
    assert.ok(!names.includes("step_picture"));
    const address = (await mcp.call("watch", { where: "panel" })).text;
    const post = async (path: string, body: unknown) => (await fetch(`${address}${path}`, { method: "POST", body: JSON.stringify(body) })).json();
    const countAfterRun = async () => {
      const { text } = await mcp.call("run", { steps });
      const pictures = await Promise.all(steps.map((_, step) => post("call", { name: "step_picture", arguments: { steps, step } }) as Promise<{ structuredContent: { picture?: StepPicture } }>));
      return { text: text.replace(/page_data_\w+/g, ""), count: pictures.filter(({ structuredContent }) => structuredContent.picture).length };
    };
    const without = await countAfterRun();
    assert.equal(without.count, 0);
    await post("pictures", true);
    assert.deepEqual(await countAfterRun(), { ...without, count: 3 });
    await mcp.call("watch", { pictures: false });
    assert.equal((await countAfterRun()).count, 0);
    await mcp.call("watch", { pictures: true });
    assert.equal((await countAfterRun()).count, 3);
  });
});

test("switches the pictures from the panel's own button", async () => {
  await withPictures("asked", async (mcp) => {
    const viewer: Session = await browser.openSession();
    await viewer.navigate((await mcp.call("watch")).text);
    const waitFor = async (pressed: boolean) => assert.ok(await poll(() => viewer["evaluate"](`document.querySelector("#pictures:not([hidden])")?.getAttribute("aria-pressed") === "${pressed}"`), { until: Boolean, timeoutMs: 10_000, intervalMs: 50 }));
    await waitFor(false);
    await viewer["evaluate"](`document.getElementById("pictures").click()`);
    await waitFor(true);
    await viewer.close();
  });
});

test("shows the pictures under the steps and enlarges one", async () => {
  await withPictures("always", async (mcp) => {
    const viewer: Session = await browser.openSession();
    await viewer.navigate((await mcp.call("watch")).text);
    await mcp.call("run", { steps: listSteps() });
    const inView = (expression: string) => viewer["evaluate"](`(() => { const view = document.querySelector("iframe").contentDocument; return ${expression}; })()`);
    const waitFor = async (condition: string) => assert.ok(await poll(() => inView(`Boolean(${condition})`), { until: Boolean, timeoutMs: 10_000, intervalMs: 50 }), condition);
    await waitFor(`view.querySelectorAll("li .picture:not([hidden]) img").length === 4 && view.querySelectorAll("li .mark").length === 2`);
    await waitFor(`view.querySelector("li.failed .reason").textContent === "Sayfada bulunamadı" && view.querySelector("li.failed .picture")`);
    await inView(`view.querySelector("li:nth-child(2) .picture").click()`);
    await waitFor(`view.querySelector("dialog[open] .mark")`);
    await viewer.close();
  });
});
