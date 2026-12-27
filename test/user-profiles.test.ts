import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { resolveExecutable } from "../src/browser/browser-choice.js";
import { ConnectedBrowser } from "../src/browser/connected-browser.js";
import { settingsSchema } from "../src/config/settings.js";
import { SessionProvider } from "../src/mcp/session-provider.js";
import { poll } from "../src/shared/time.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";

const PROFILES = { Default: { name: "Kişisel" }, "Profile 1": { name: "İş" }, "Profile 2": { name: "İş" } };

let site: FixtureSite;
let directory: string;
let user: ChildProcess;

const settingsFor = (profile = "") => settingsSchema.parse({ browser: { connect: "auto", profile, userDataDirectory: join(directory, "user") } });

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-profiles-"));
  site = await startFixtureSite();
  await mkdir(join(directory, "user"));
  await writeFile(join(directory, "user", "Local State"), JSON.stringify({ profile: { info_cache: PROFILES } }));
  user = spawn(await resolveExecutable(settingsFor().browser), ["--window-position=-2400,0", `--user-data-dir=${join(directory, "user")}`, "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", "about:blank"], { stdio: "ignore" });
  const isReady = () => readFile(join(directory, "user", "DevToolsActivePort"), "utf8").then((text) => text.includes("/devtools/"), () => false);
  assert.ok(await poll(isReady, { until: Boolean, timeoutMs: 15_000, intervalMs: 100 }));
});
after(async () => {
  site?.close();
  const closed = new Promise((resolve) => user?.once("exit", resolve));
  user?.kill();
  await closed;
  await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function runIn(profile: string, steps: Step[]) {
  const browser = await ConnectedBrowser.connect(settingsFor(profile));
  try {
    const report = await runTask(await browser.openSession(), steps);
    assert.equal(report.status, "done", report.reason);
    return report.data!;
  } finally {
    await browser.close();
  }
}

test("does not connect before the user chose one of several profiles", async () => {
  await assert.rejects(ConnectedBrowser.connect(settingsFor()), /has not chosen one/);
  await assert.rejects(ConnectedBrowser.connect(settingsFor("Profile 9")), /has not chosen one/);
});

test("offers the profiles by name and accepts only these", async () => {
  process.env.TEKMIL_CONFIG = join(directory, "config.json");
  await writeFile(process.env.TEKMIL_CONFIG, "{}");
  const provider = new SessionProvider(settingsFor());
  const { selected, profiles } = await provider.describeChoices();
  assert.equal(selected, "");
  assert.deepEqual(profiles, [{ name: "Default", title: "Kişisel" }, { name: "Profile 1", title: "İş (Profile 1)" }, { name: "Profile 2", title: "İş (Profile 2)" }]);
  await assert.rejects(provider.choose("Profile 9"), /Unknown profile/);
  await provider.choose("Profile 1");
  assert.equal((await provider.describeChoices()).selected, "Profile 1");
  assert.equal(JSON.parse(await readFile(process.env.TEKMIL_CONFIG, "utf8")).browser.profile, "Profile 1");
});

test("works inside the chosen profile and leaves the others alone", async () => {
  const mark = (value: string): Step[] => [{ goto: `${site.url}/profile-mark?value=${value}` }];
  const readMark: Step[] = [{ goto: `${site.url}/profile-mark` }, { read: { name: "mark", selector: "#mark" } }];
  await runIn("Profile 1", mark("bir"));
  await runIn("Profile 2", mark("iki"));
  assert.equal((await runIn("Profile 1", readMark)).mark, "bir");
  assert.equal((await runIn("Profile 2", readMark)).mark, "iki");
  assert.equal((await runIn("Default", readMark)).mark, "yok");
});
