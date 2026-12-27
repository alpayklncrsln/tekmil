import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import { matchDefaultBrowser, parseDefaultId, type InstalledBrowser } from "../src/browser/installed-browsers.js";
import { loadSettings, saveBrowserSettings, settingsSchema } from "../src/config/settings.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";
import { exampleSettingsPath } from "./support/mcp-client.js";

type SettingsInput = Parameters<typeof settingsSchema.parse>[0];

let directory: string;
let site: FixtureSite;
let browser: Browser;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-settings-"));
  site = await startFixtureSite();
  browser = await Browser.launch(settingsSchema.parse({}));
});
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

async function loadFrom(content: unknown) {
  const path = join(directory, "config.json");
  await writeFile(path, JSON.stringify(content));
  return loadSettings(path);
}

async function runWith(settings: SettingsInput, page: string, ...steps: Step[]) {
  const session = await browser.openSession(settingsSchema.parse(settings));
  try {
    return await runTask(session, [{ goto: `${site.url}${page}` }, ...steps]);
  } finally {
    await session.close();
  }
}

test("example file lists exactly the defaults", async () => {
  assert.deepEqual(JSON.parse(await readFile(exampleSettingsPath, "utf8")), settingsSchema.parse({}));
});

test("fills missing settings with defaults", async () => {
  const settings = await loadFrom({ report: { viewMaxLength: 500 } });
  const defaults = settingsSchema.parse({});
  assert.deepEqual(settings, { ...defaults, report: { ...defaults.report, viewMaxLength: 500 } });
});

test("rejects missing files, unknown keys and bad values", async () => {
  await assert.rejects(loadSettings(join(directory, "missing.json")));
  await assert.rejects(loadFrom({ browser: { headles: true } }), /headles/);
  await assert.rejects(loadFrom({ behavior: { nameMatching: "fuzzy" } }), /nameMatching/);
});

test("contains matching accepts a single partial match", async () => {
  const report = await runWith({ behavior: { nameMatching: "contains" } }, "/tricky", { click: { link: "Silinen" } });
  assert.equal(report.status, "done", report.reason);
  assert.match(report.url, /#deleted$/);
});

test("contains matching still stops when several match", async () => {
  const report = await runWith({ behavior: { nameMatching: "contains" } }, "/list", { click: { link: "defter" } });
  assert.equal(report.status, "stopped");
  assert.match(report.reason!, /more than one/);
});

test("accepts confirmations when configured", async () => {
  const report = await runWith(
    { behavior: { confirmDialogs: "accept" } },
    "/tricky",
    { click: { button: "Sor" } },
    { wait: { text: "evet" } },
  );
  assert.equal(report.status, "done", report.reason);
  assert.match(report.notes![0], /accepted/);
});

test("blocks configured resources and url patterns", async () => {
  await runWith({ network: { blockedResources: ["image"] } }, "/image");
  await runWith({ network: { blockedUrls: ["*pixel*"] } }, "/image");
  assert.equal(site.requestCount("/pixel.svg"), 0);
  await runWith({}, "/image");
  assert.equal(site.requestCount("/pixel.svg"), 1);
});

test("view setting controls when the view is reported", async () => {
  const failingWait: Step = { wait: { text: "asla gelmez", timeoutMs: 100 } };
  const always = await runWith({ report: { view: "always" } }, "/list");
  assert.match(always.view!, /Mavi defter 1/);
  const never = await runWith({ report: { view: "never" } }, "/list", failingWait);
  assert.equal(never.status, "stopped");
  assert.equal(never.view, undefined);
});

test("element timeout is configurable", async () => {
  const startedAt = performance.now();
  const report = await runWith({ timing: { elementTimeoutMs: 200 } }, "/list", { click: { button: "Yok" } });
  assert.equal(report.status, "stopped");
  assert.ok(performance.now() - startedAt < 4_000);
});

test("remembers the chosen browser and keeps the other settings", async () => {
  const path = join(directory, "choice.json");
  await writeFile(path, JSON.stringify({ browser: { executablePath: "C:/old.exe", headless: false }, report: { viewMaxLength: 500 } }));
  await saveBrowserSettings({ name: "edge", executablePath: "" }, path);
  const { browser: chosen, report } = await loadSettings(path);
  assert.deepEqual([chosen.name, chosen.executablePath, chosen.headless, report.viewMaxLength], ["edge", "", false, 500]);
});

test("recognises the default browser on every system", () => {
  const installed: InstalledBrowser[] = [{ name: "chrome", title: "Chrome", path: "c" }, { name: "brave", title: "Brave", path: "b" }, { name: "firefox", title: "Firefox", path: "f" }];
  assert.equal(matchDefaultBrowser(installed, "BraveHTML")?.name, "brave");
  assert.equal(matchDefaultBrowser(installed, "FirefoxURL-308046B0AF4A39CB")?.name, "firefox");
  assert.equal(matchDefaultBrowser(installed, "IE.HTTPS"), undefined);
  const nameOn = (platform: NodeJS.Platform, output: string) => matchDefaultBrowser(installed, parseDefaultId(platform, output))?.name;
  assert.equal(nameOn("linux", "firefox_firefox.desktop\n"), "firefox");
  assert.equal(nameOn("linux", "brave-browser.desktop\n"), "brave");
  assert.equal(nameOn("darwin", '{\n LSHandlerRoleAll = "com.brave.browser";\n LSHandlerURLScheme = http;\n},\n{\n LSHandlerRoleAll = "org.mozilla.firefox";\n LSHandlerURLScheme = https;\n}'), "firefox");
  assert.equal(matchDefaultBrowser(installed, undefined)?.name, "chrome");
});
