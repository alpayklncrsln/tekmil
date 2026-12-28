import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { LoginState, Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { SavedLogins } from "../src/tasks/saved-logins.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startFixtureSite, type FixtureSite } from "./support/fixture-site.js";

let site: FixtureSite;
let browser: Browser;
let session: Session;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-logins-"));
  [site, browser] = await Promise.all([startFixtureSite(), Browser.launch(settingsSchema.parse({ logins: { directory } }))]);
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

const open = (path: string): Step => ({ goto: site.url + path });
const signIn = (): Step[] => [open("/storage"), { click: { button: "Kaydet" } }, { wait: { text: "cookie: who=me" } }];

test("tests an API with the login of the browser", async () => {
  const me = (rest: object): Step => ({ request: { url: `${site.url}/api/me`, ...rest } });
  assert.equal((await runTask(session, [me({ status: 401 })])).status, "done");
  assert.match((await runTask(session, [me({})])).reason!, /\/api\/me returned 401/);
  const { status, reason, data } = await runTask(session, [...signIn(), me({ body: "{}", contains: '"method":"POST"', maxMs: 5_000, name: "me" })]);
  assert.equal(status, "done", reason);
  assert.match(String(data!.me), /^200, \d+ ms,\{"user":"me"/);
  assert.match((await runTask(session, [me({ contains: "yok" })])).reason!, /expected it to contain "yok"/);
});

test("keeps a login unreadable on disk and still opens those of earlier versions", async () => {
  const folder = await mkdtemp(join(directory, "sealed-"));
  const logins = new SavedLogins(folder);
  const state = { cookies: [{ name: "sid", value: "çok-gizli-oturum" }] } as unknown as LoginState;
  await logins.save("ada", state);
  const read = () => readFile(join(folder, "ada.json"), "utf8");
  assert.doesNotMatch(await read(), /sid|gizli/);
  assert.deepEqual(await new SavedLogins(folder).load("ada"), state);
  await writeFile(join(folder, "ada.json"), JSON.stringify(state));
  assert.deepEqual(await logins.load("ada"), state);
  assert.doesNotMatch(await read(), /gizli/);
  const sealed = await read();
  await writeFile(join(folder, "ada.json"), `${sealed.slice(0, -8)}AAAAAAA=`);
  await assert.rejects(logins.load("ada"), /same user on the same computer/);
  assert.deepEqual(await logins.list(), ["ada"]);
});

test("keeps a login for later sessions and signs out", async () => {
  await runTask(session, [...signIn(), { login: { save: "ali" } }]);
  const later = await browser.openSession();
  try {
    const { status, reason } = await runTask(later, [{ login: { use: "ali" } }, open("/storage"), { wait: { text: "cookie: who=me, storage: me" } }]);
    assert.equal(status, "done", reason);
    const signedOut = await runTask(later, [{ login: { clear: true } }, open("/storage"), { wait: { text: "cookie: none, storage: none" } }]);
    assert.equal(signedOut.status, "done", signedOut.reason);
    assert.match((await runTask(later, [{ login: { use: "yok" } }])).reason!, /No saved login "yok"\. Saved logins: ali/);
  } finally {
    await later.close();
  }
});

test("drags with the browser's own drag and drop and with pointer events", async () => {
  const native = await runTask(session, [open("/board"), { drag: { from: { button: "Görev" }, to: { button: "Kutu" } } }, { wait: { text: "bırakıldı: görev", timeoutMs: 1_000 } }]);
  assert.equal(native.status, "done", native.reason);
  const pointer = await runTask(session, [open("/board"), { drag: { from: { button: "Tutamaç" }, to: { button: "Hedef" } } }, { wait: { text: "taşındı", timeoutMs: 1_000 } }]);
  assert.equal(pointer.status, "done", pointer.reason);
});

test("tries another language, time zone, place, theme and date, only for one job", async () => {
  const read: Step = { read: { name: "environment", selector: "#environment" } };
  const ordinary = await runTask(session, [open("/environment"), read]);
  const { status, reason } = await runTask(session, [
    { environment: { language: "de-DE", timezone: "America/New_York", location: { latitude: 41, longitude: 29 }, colorScheme: "dark", time: "2031-05-01T12:00:00Z" } },
    open("/environment"),
    { wait: { text: "de-DE America/New_York 2031 koyu 41,29", timeoutMs: 3_000 } },
  ]);
  assert.equal(status, "done", `${reason} ${JSON.stringify(ordinary.data)}`);
  assert.deepEqual((await runTask(session, [open("/environment"), read])).data, ordinary.data);
});

test("waits as long as a busy server asks before trying again", async () => {
  const startedAt = Date.now();
  const { status, reason } = await runTask(session, [{ request: { url: `${site.url}/api/busy`, contains: "hazır" } }]);
  assert.equal(status, "done", reason);
  assert.ok(Date.now() - startedAt >= 1_000);
});
