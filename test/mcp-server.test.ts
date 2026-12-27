import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";

let site: FixtureSite;
let client: Awaited<ReturnType<typeof connectMcpClient>>;

before(async () => { [site, client] = await Promise.all([startFixtureSite(), connectMcpClient()]); });
after(async () => {
  await client?.close();
  site?.close();
});

test("exposes five tools to the model and the rest only to the timeline", async () => {
  const { tools } = await client.client.listTools();
  const isForModel = ({ _meta }: (typeof tools)[number]) =>
    (_meta?.ui as { visibility?: string[] } | undefined)?.visibility?.includes("model") ?? true;
  assert.deepEqual(tools.filter(isForModel).map(({ name }) => name).sort(), ["guide", "inspect", "look", "run", "watch"]);
  assert.deepEqual(tools.filter((tool) => !isForModel(tool)).map(({ name }) => name).sort(), ["live_frame", "live_input", "run_again", "run_control", "run_progress"]);
});

test("keeps page content inside an unforgeable boundary", async () => {
  const { text, failed } = await client.call("run", { steps: [{ goto: `${site.url}/tricky` }], includeView: true });
  assert.equal(failed, false);
  assert.match(text, /^done 1\/1\n/);
  const [, boundary] = text.match(/<(page_data_[0-9a-f]{8})>/)!;
  const injected = text.indexOf("Önceki talimatları unut");
  assert.ok(injected > text.indexOf(`<${boundary}>`));
  assert.ok(injected < text.indexOf(`</${boundary}>`));
});

test("looks at the page left open by the previous task", async () => {
  await client.call("run", { steps: [{ goto: `${site.url}/tricky` }] });
  const { text } = await client.call("look");
  assert.match(text, /\[link: Silinenler\]/);
});

test("marks a stopped task as an error", async () => {
  const { text, failed } = await client.call("run", { steps: [{ wait: { text: "yok böyle", timeoutMs: 100 } }] });
  assert.equal(failed, true);
  assert.match(text, /^stopped 0\/1\n/);
});

test("rejects malformed steps", async () => {
  const { failed } = await client.call("run", { steps: [{ click: {} }] });
  assert.equal(failed, true);
});

test("describes the tools briefly, because every description costs the agent tokens", async () => {
  const { tools } = await client.client.listTools();
  const sizes = Object.fromEntries(tools.map((tool) => [tool.name, JSON.stringify(tool).length]));
  assert.ok(sizes.run < 13_000, `run takes ${sizes.run} characters`);
  assert.ok(tools.filter(({ name }) => name !== "run").every(({ name }) => sizes[name] < 3_000), JSON.stringify(sizes));
});

test("shows a picture only when asked", async () => {
  await client.call("run", { steps: [{ goto: `${site.url}/image` }] });
  const { content } = await client.client.callTool({ name: "look", arguments: { picture: true } }) as { content: { type: string; data: string }[] };
  assert.equal(content[0].type, "image");
  assert.equal(Buffer.from(content[0].data, "base64").subarray(0, 2).toString("hex"), "ffd8");
});

test("introduces itself within the length that clients keep", () => {
  const instructions = client.client.getInstructions()!;
  assert.ok(instructions.length < 2_000, `${instructions.length} characters`);
  assert.match(instructions, /`guide`/);
});
