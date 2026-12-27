import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { ConnectedBrowser } from "../src/browser/connected-browser.js";
import { parseConnectAddress } from "../src/browser/connect-address.js";
import { settingsSchema } from "../src/config/settings.js";
import type { Report } from "../src/tasks/report.js";
import { stepListSchema, type Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { connectMcpClient } from "./support/mcp-client.js";
import { UserBrowser } from "./support/user-browser.js";

let site: FixtureSite;
let user: UserBrowser;
let directory: string;
let userTab: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-connect-"));
  [site, user] = await Promise.all([startFixtureSite(), UserBrowser.start()]);
});
beforeEach(async () => {
  user.approval = "allow";
  userTab = await user.openTab(`${site.url}/storage`);
  await user.evaluate(userTab, "document.querySelector('button').click()");
});
afterEach(async () => {
  for (const { targetId } of (await user.listTabs()).slice(1)) await user.closeTab(targetId);
});
after(async () => {
  await user?.dispose();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const parse = (connect: string, rest: object = {}) => settingsSchema.parse({ browser: { connect }, files: { downloadDirectory: join(directory, "downloads") }, logins: { directory: join(directory, "logins") }, ...rest });

async function withConnection<T>(job: (browser: ConnectedBrowser) => Promise<T>, rest: object = {}): Promise<T> {
  const browser = await ConnectedBrowser.connect(parse(user.portAddress, rest));
  try {
    return await job(browser);
  } finally {
    await browser.close();
  }
}

const runSteps = (...steps: Step[]): Promise<Report> => withConnection(async (browser) => runTask(await browser.openSession(), steps));

async function startMcp(settings: object) {
  const path = join(directory, "config.json");
  await writeFile(path, JSON.stringify(settings));
  return connectMcpClient(path);
}

const openStorage = (): Step => ({ goto: `${site.url}/storage` });

test("is off by default and accepts only addresses of this computer", () => {
  assert.equal(settingsSchema.parse({}).browser.connect, "");
  assert.deepEqual(parseConnectAddress("localhost:9222"), { host: "127.0.0.1:9222" });
  assert.deepEqual(parseConnectAddress("http://[::1]:9222/"), { host: "[::1]:9222" });
  assert.deepEqual(parseConnectAddress("ws://127.0.0.1:9222/devtools/browser/abc"), { host: "127.0.0.1:9222", path: "/devtools/browser/abc" });
  const refused = ["192.168.1.5:9222", "0.0.0.0:9222", "example.com:9222", "127.0.0.1.example.com:9222", "127.0.0.1:9222@example.com:9222", "https://127.0.0.1:9222", "127.0.0.1", "ws://127.0.0.1:9222/devtools/page/abc", "ws://example.com:9222/devtools/browser/abc", "[::ffff:10.0.0.1]:9222", "localhost.example.com:9222", "yes"];
  for (const address of refused) assert.throws(() => parse(address), /address on this computer/, address);
});

test("refuses settings that only a browser of its own can enforce", async () => {
  const address = "127.0.0.1:9222";
  assert.throws(() => settingsSchema.parse({ browser: { connect: address }, network: { allowedHosts: ["example.com"] } }), /allowedHosts/);
  assert.throws(() => settingsSchema.parse({ browser: { connect: address, extraArguments: ["--proxy-server=x"] } }), /extraArguments/);
  await assert.rejects(startMcp({ browser: { connect: address }, network: { allowedHosts: ["example.com"] } }));
});

test("works in its own tab with the user's sign-in and closes only that tab", async () => {
  const before = await user.listTabs();
  await withConnection(async (browser) => {
    const sessions = await Promise.all([browser.openSession(), browser.openSession()]);
    for (const session of sessions) {
      const report = await runTask(session, [openStorage(), { wait: { text: "cookie: who=me, storage: me" } }]);
      assert.equal(report.status, "done", report.reason);
    }
    assert.equal((await user.listTabs()).length, before.length + 2);
  });
  assert.deepEqual((await user.waitForTabs(before.length)).map(({ targetId }) => targetId).sort(), before.map(({ targetId }) => targetId).sort());
  assert.match(await user.evaluate(userTab, "stored.textContent"), /who=me/);
});

test("clicks, types and takes pictures behind the user's tab", async () => {
  await withConnection(async (browser) => {
    const session = await browser.openSession();
    const front = await user.openTab(`${site.url}/list`);
    const report = await runTask(session, [
      { goto: `${site.url}/shortcuts` },
      { click: { field: "Not" } },
      { press: "Control+A" },
      { press: "x" },
      { expect: { field: "Not", value: "x" } },
      { screen: "phone" },
      { goto: `${site.url}/tricky` },
      { click: { button: "Geç" } },
      { click: { button: "GİRİŞ" } },
      { wait: { text: "girildi" } },
    ]);
    assert.equal(report.status, "done", report.reason);
    const startedAt = Date.now();
    assert.ok((await session.captureScreenshot()).length > 1_000);
    assert.ok(Date.now() - startedAt < 2_000);
    assert.equal(await user.evaluate(front, "document.visibilityState"), "visible");
  });
});

test("follows its own new tabs but never the user's", async () => {
  await withConnection(async (browser) => {
    const session = await browser.openSession();
    const opened = await user.openTab(`${site.url}/list`);
    await user.evaluate(userTab, `void open("${site.url}/clock")`);
    const before = (await user.listTabs()).length;
    const report = await runTask(session, [{ goto: `${site.url}/tricky` }, { click: { link: "Yeni sekme" } }, { wait: { text: "Sipariş alındı" } }]);
    assert.equal(report.status, "done", report.reason);
    assert.match(report.notes!.join(), /opened in this tab instead/);
    const tabs = await user.waitForTabs(before);
    assert.ok(tabs.some(({ targetId }) => targetId === opened));
    assert.ok(tabs.some(({ url }) => url.endsWith("/clock")));
  });
});

test("refuses everything that reaches the whole profile", async () => {
  const describeUser = () => user.evaluate(userTab, "[document.cookie, localStorage.who, navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone].join()");
  const before = await describeUser();
  const steps: Step[] = [
    { login: { save: "ben" } },
    { login: { clear: true } },
    { environment: { language: "de-DE" } },
    { environment: { timezone: "Asia/Tokyo" } },
    { environment: { location: { latitude: 1, longitude: 2 } } },
  ];
  for (const step of steps) assert.match((await runSteps(openStorage(), step)).reason!, /is refused while connected to the user's own browser/);
  const download = await runSteps({ goto: `${site.url}/files` }, { download: { link: "Raporu indir", name: "rapor" } });
  assert.match(download.reason!, /download step is refused/);
  await withConnection(async (browser) => {
    const session = await browser.openSession();
    await assert.rejects(session.restoreLogin({ url: site.url, cookies: [], storage: {} } as never), /login.use is refused/);
    await assert.rejects((session as any).target.configureBrowser("Storage.clearCookies", {}), /refused/);
  });
  assert.equal(await describeUser(), before);
  assert.deepEqual(await readdir(join(directory, "logins")).catch(() => []), []);
});

test("keeps conditions that belong to one tab in that tab", async () => {
  await withConnection(async (browser) => {
    const session = await browser.openSession();
    const describeUser = () => user.evaluate(userTab, "[matchMedia('(prefers-color-scheme: dark)').matches, navigator.onLine, innerWidth, Date.now() > 1e12].join()");
    const before = await describeUser();
    for (const colorScheme of ["dark", "light"] as const) {
      const report = await runTask(session, [{ environment: { colorScheme, time: "1999-01-01T00:00:00Z" } }, { screen: "phone" }, openStorage(), { network: "offline" }, openStorage()]);
      assert.match(report.reason!, /^Step 5/);
      assert.equal(await describeUser(), before);
    }
    assert.equal((await runTask(session, [openStorage()])).status, "done");
  });
});

test("closes its tab even when the page asks before leaving", async () => {
  const before = (await user.listTabs()).length;
  await withConnection(async (browser) => {
    const session = await browser.openSession();
    assert.equal((await runTask(session, [openStorage(), { click: { button: "Kaydet" } }])).status, "done");
    const own = (await user.listTabs()).find(({ targetId }) => targetId !== userTab)!;
    await user.evaluate(own.targetId, "addEventListener('beforeunload', (event) => event.preventDefault())");
    assert.notEqual(own.targetId, userTab);
  });
  assert.equal((await user.listTabs()).length, before);
});

test("connects through the browser's own permission prompt", async () => {
  const settings = parse(user.approvalAddress);
  const browser = await ConnectedBrowser.connect(settings);
  try {
    assert.equal((await runTask(await browser.openSession(), [openStorage(), { wait: { text: "who=me" } }])).status, "done");
    assert.equal(user.requestedPaths.at(-1), "/devtools/browser");
  } finally {
    await browser.close();
  }
  for (const approval of ["reject", "ignore"] as const) {
    user.approval = approval;
    const attempts = user.requestedPaths.length;
    await assert.rejects(ConnectedBrowser.connect(settings, 300), /chrome:\/\/inspect\/#remote-debugging/);
    assert.equal(user.requestedPaths.length, attempts + 1);
  }
});

test("accepts the full socket address", async () => {
  const browser = await ConnectedBrowser.connect(parse(user.socketAddress));
  assert.equal(browser.closed, false);
  await browser.close();
});

test("the agent cannot turn the connection on or pick another browser", async () => {
  assert.throws(() => stepListSchema.parse([{ connect: user.portAddress }]));
  const before = (await user.listTabs()).length;
  const launching = await startMcp({});
  try {
    const { text } = await launching.call("run", { steps: [openStorage()], connect: user.portAddress, includeView: true });
    assert.match(text, /cookie: none/);
    assert.equal((await user.listTabs()).length, before);
  } finally {
    await launching.close();
  }
  const connected = await startMcp({ browser: { connect: user.portAddress } });
  try {
    assert.match(connected.client.getInstructions()!, /act as the signed-in user/);
    assert.match((await connected.call("run", { steps: [openStorage()], browsers: ["chrome"] })).text, /Another browser cannot be chosen/);
    assert.match((await connected.call("watch", { browser: "edge" })).text, /Another browser cannot be chosen/);
  } finally {
    await connected.close();
  }
});

test("recovers from a closed tab and a lost browser, and leaves nothing open", async () => {
  const mcp = await startMcp({ browser: { connect: user.approvalAddress } });
  const run = () => mcp.call("run", { steps: [openStorage()] });
  try {
    const known = new Set((await user.listTabs()).map(({ targetId }) => targetId));
    const findOwnTab = async () => (await user.listTabs()).find(({ targetId }) => !known.has(targetId));
    assert.match((await run()).text, /^done/);
    await user.closeTab((await findOwnTab())!.targetId);
    assert.match((await run()).text, /^done/);

    const waiting = mcp.call("run", { steps: [{ wait: { text: "asla gelmez", timeoutMs: 20_000 } }] });
    await new Promise((resolve) => setTimeout(resolve, 500));
    await user.quit();
    assert.match((await waiting).text, /the next run (?:connects again|opens a new tab)/);
    assert.match((await run()).text, /Cannot connect to the user's browser/);

    await user.launch();
    userTab = await user.openTab(`${site.url}/list`);
    assert.match((await run()).text, /^done/);
  } finally {
    await mcp.close();
  }
  assert.deepEqual((await user.waitForTabs(1)).map(({ targetId }) => targetId), [userTab]);
});
