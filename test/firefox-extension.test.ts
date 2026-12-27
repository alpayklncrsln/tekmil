import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { ConnectedBrowser } from "../src/browser/connected-browser.js";
import { FIREFOX_EXTENSION_DIRECTORY } from "../src/browser/extension-link.js";
import { findInstalledBrowsers } from "../src/browser/installed-browsers.js";
import { readUserProfiles } from "../src/browser/user-profiles.js";
import { settingsSchema } from "../src/config/settings.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { UserFirefox } from "./support/user-firefox.js";

const firefox = findInstalledBrowsers().find(({ name }) => name === "firefox");
const options = { skip: !firefox && "Firefox is not installed" };

let site: FixtureSite;
let directory: string;
let user: UserFirefox;
let connected: ConnectedBrowser | undefined;

const settings = () => settingsSchema.parse({ browser: { name: "firefox", connect: "extension", userDataDirectory: directory } });
const open = (path: string): Step => ({ goto: site.url + path });

async function connect(): Promise<ConnectedBrowser> {
  [connected] = await Promise.all([ConnectedBrowser.connect(settings()), user.answer("allow")]);
  return connected;
}

async function runIn(browser: ConnectedBrowser, ...steps: Step[]) {
  const report = await runTask(await browser.openSession(), steps, true);
  assert.equal(report.status, "done", `${report.reason}\n${report.view}`);
  return report;
}

before(async () => {
  if (!firefox) return;
  directory = await mkdtemp(join(tmpdir(), "tekmil-firefox-extension-"));
  [site, user] = await Promise.all([startFixtureSite(), UserFirefox.start(firefox.path, directory)]);
  await user.install(FIREFOX_EXTENSION_DIRECTORY);
});
after(async () => {
  await connected?.close();
  await user?.close();
  site?.close();
  if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test("lists only the Firefox profiles that were used", options, async () => {
  assert.deepEqual((await readUserProfiles({ executable: firefox!.path, dataDirectory: directory })).map(({ name }) => name), ["Kişisel"]);
});

test("stops when the user refuses in Firefox", options, async () => {
  await Promise.all([assert.rejects(ConnectedBrowser.connect(settings()), /The user refused/), user.answer("refuse")]);
});

test("fills a form in the user's own Firefox", options, async () => {
  const { data } = await runIn(await connect(),
    open("/form"),
    { type: { field: "Ad", text: "Işıl" } },
    { type: { field: "Mesaj", text: "iki\nsatır" } },
    { select: { field: "Konu", option: "İade" } },
    { click: { field: "Onaylıyorum" } },
    { click: { button: "gönder" } },
    { wait: { text: "Teşekkürler" } },
    { read: { name: "submitted", selector: "#submitted" } },
  );
  const { name, topic, consent } = JSON.parse(data!.submitted as string);
  assert.deepEqual([name, topic, consent], ["Işıl", "return", "on"]);
});

test("works inside embedded frames and drags through the Firefox extension", options, async () => {
  const browser = connected!;
  await runIn(browser,
    open("/frames"),
    { frame: "Kart kutusu" },
    { type: { field: "Not", text: "4242" } }, { press: "Enter" }, { wait: { text: "gönderildi: 4242" } },
    { frame: "yerel" },
    { click: { button: "Say" } }, { wait: { text: "tık 1" } },
  );
  await runIn(browser, open("/board"), { drag: { from: { button: "Görev" }, to: { button: "Kutu" } } }, { wait: { text: "bırakıldı: görev" } });
});

test("never takes an unreachable page for an opened one in the user's Firefox", options, async () => {
  const session = await connected!.openSession();
  const { status, reason } = await runTask(session, [open("/form"), open("/list"), open("/form"), { goto: "http://127.0.0.1:50999/" }]);
  assert.equal(status, "stopped");
  assert.match(reason!, /^Step 4: Cannot open the page: net::ERR_CONNECTION_REFUSED/);
  assert.equal((await runTask(session, [open("/list")])).status, "done");
  await session.close();
});

test("closes only its own tabs in the user's Firefox", options, async () => {
  const own = await user.openTab(`${site.url}/list`);
  await connected!.close();
  connected = undefined;
  await new Promise((resolve) => setTimeout(resolve, 500));
  const tabs = await user.listTabs();
  assert.ok(tabs.some(({ context }) => context === own));
  assert.ok(!tabs.some(({ url }) => /\/(form|frames|board)/.test(url)));
});
