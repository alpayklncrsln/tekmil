import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import { ConnectedBrowser } from "../src/browser/connected-browser.js";
import { findInstalledBrowsers } from "../src/browser/installed-browsers.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { startHardSite } from "./support/hard-site.js";

const settings = settingsSchema.parse({ browser: { name: "firefox" } });
const options = { skip: !findInstalledBrowsers().some(({ name }) => name === "firefox") && "Firefox is not installed" };

let site: FixtureSite;
let hardSite: Awaited<ReturnType<typeof startHardSite>>;
let browser: Browser;
let session: Session;

before(async () => {
  if (options.skip) return;
  [site, hardSite, browser] = await Promise.all([startFixtureSite(), startHardSite(), Browser.launch(settings)]);
  session = await browser.openSession();
});
after(async () => {
  await browser?.close();
  site?.close();
  hardSite?.close();
});

const run = (...steps: Step[]) => runTask(session, steps, true);
const open = (path: string): Step => ({ goto: site.url + path });

test("fills a form and reads the answer in Firefox", options, async () => {
  const { status, reason, url } = await run(
    open("/form"),
    { type: { field: "Ad", text: "Işıl" } },
    { select: { field: "Konu", option: "İade" } },
    { click: { field: "Onaylıyorum" } },
    { click: { button: "gönder" } },
    { wait: { text: "Teşekkürler" } },
  );
  assert.equal(status, "done", reason);
  assert.ok(url.startsWith(site.url));
});

test("clicks and types inside embedded frames in Firefox", options, async () => {
  const { status, reason } = await run(
    open("/frames"),
    { frame: "Kart kutusu" },
    { type: { field: "Not", text: "4242" } }, { press: "Enter" }, { wait: { text: "gönderildi: 4242" } },
    { frame: "yerel" },
    { click: { button: "Say" } }, { wait: { text: "tık 1" } },
  );
  assert.equal(status, "done", reason);
});

test("double-clicks in Firefox", options, async () => {
  const { status, reason, data } = await run({ goto: `${hardSite.url}/details` }, { mouse: { on: { button: "Dosya" }, double: true } }, { read: { name: "log", selector: "#log" } });
  assert.equal(status, "done", reason);
  assert.equal(data!.log, "çift;");
});

test("says plainly what Firefox cannot do", options, async () => {
  const { reason } = await run(open("/form"), { script: { name: "x", code: "return 1" } });
  assert.match(reason!, /Firefox cannot run `script` steps: it has no read-only mode/);
  const live = await run(open("/form"), { wait: { message: "x" } });
  assert.match(live.reason!, /Firefox does not show live messages/);
  await assert.rejects(ConnectedBrowser.connect(settingsSchema.parse({ browser: { name: "firefox", connect: "auto" } })), /only be reached through the Tekmil extension/);
});
