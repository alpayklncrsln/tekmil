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

test("exposes three tools to the model and the rest only to the timeline", async () => {
  const { tools } = await client.client.listTools();
  const isForModel = ({ _meta }: (typeof tools)[number]) =>
    (_meta?.ui as { visibility?: string[] } | undefined)?.visibility?.includes("model") ?? true;
  assert.deepEqual(tools.filter(isForModel).map(({ name }) => name).sort(), ["look", "run", "watch"]);
  assert.deepEqual(tools.filter((tool) => !isForModel(tool)).map(({ name }) => name).sort(), ["live_frame", "live_input", "run_control", "run_progress"]);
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
